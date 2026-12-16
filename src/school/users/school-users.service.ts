import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model, type QueryFilter } from 'mongoose';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { PasswordService } from '../../auth/password.service.js';
import { RolePermissionsService } from '../../auth/role-permissions.service.js';
import { TokensService } from '../../auth/tokens.service.js';
import type { CredentialsDetails } from '../../mail/mail.service.js';
import { MailService } from '../../mail/mail.service.js';
import { PasswordResetToken } from '../../schemas/password-reset-token.schema.js';
import { Medium } from '../../schemas/medium.schema.js';
import { RefreshToken } from '../../schemas/refresh-token.schema.js';
import { Standard } from '../../schemas/standard.schema.js';
import { Subject } from '../../schemas/subject.schema.js';
import { Tenant, type TenantDocument } from '../../schemas/tenant.schema.js';
import {
  User,
  USER_ROLES,
  type AccountStatus,
  type UserDocument,
  type UserRole,
} from '../../schemas/user.schema.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type { ListUsersQueryDto } from './dto/list-users-query.dto.js';
import type { UpdateStudentSubjectsDto } from './dto/update-student-subjects.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import {
  buildStudentProfile,
  loadStudentProfileScope,
  toStudentProfileRecord,
  type StudentProfileDocumentValue,
} from './student-profile.js';
import type {
  CreateUserResult,
  GeneratedCredentials,
  SchoolUserRecord,
  SchoolUsersPage,
  SchoolUsersSummary,
} from './school-users.types.js';

interface ActorScope {
  tenantId: Types.ObjectId;
  actorId: Types.ObjectId;
}

@Injectable()
export class SchoolUsersService {
  private readonly logger = new Logger(SchoolUsersService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly passwordService: PasswordService,
    private readonly tokensService: TokensService,
    private readonly rolePermissions: RolePermissionsService,
    private readonly mailService: MailService,
    @InjectModel(Tenant.name) private readonly tenantModel: Model<Tenant>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(Subject.name) private readonly subjectModel: Model<Subject>,
    @InjectModel(Medium.name) private readonly mediumModel: Model<Medium>,
    @InjectModel(Standard.name) private readonly standardModel: Model<Standard>,
    @InjectModel(RefreshToken.name)
    private readonly refreshTokenModel: Model<RefreshToken>,
    @InjectModel(PasswordResetToken.name)
    private readonly passwordResetTokenModel: Model<PasswordResetToken>,
  ) {}

  async list(
    auth: AuthIdentity,
    query: ListUsersQueryDto,
  ): Promise<SchoolUsersPage> {
    const { tenantId } = this.scope(auth);
    const filter: QueryFilter<User> = { tenantId };

    if (query.search) {
      const pattern = new RegExp(escapeRegex(query.search), 'i');

      filter.$or = [{ name: pattern }, { email: pattern }];
    }

    if (query.role) {
      await this.ensureRoleExists(tenantId, query.role);
      filter.role = query.role;
    }

    if (query.status) {
      filter.status = query.status;
    }

    if (query.mediumId) {
      filter['studentProfile.mediumId'] = new Types.ObjectId(query.mediumId);
    }

    if (query.standardId) {
      filter['studentProfile.standardId'] = new Types.ObjectId(
        query.standardId,
      );
    }

    const sort: Record<string, 1 | -1> = {
      [query.sort]: query.dir === 'asc' ? 1 : -1,
      _id: 1,
    };

    const [users, total, summary] = await Promise.all([
      this.userModel
        .find(filter)
        .sort(sort)
        .skip((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .exec(),
      this.userModel.countDocuments(filter).exec(),
      this.buildSummary(tenantId),
    ]);

    return {
      items: users.map((user) => this.toRecord(user)),
      total,
      page: query.page,
      pageSize: query.pageSize,
      summary,
    };
  }

  async detail(auth: AuthIdentity, id: string): Promise<SchoolUserRecord> {
    const { tenantId } = this.scope(auth);
    const user = await this.findUser(tenantId, id);

    return this.toRecord(user);
  }

  async create(
    auth: AuthIdentity,
    dto: CreateUserDto,
  ): Promise<CreateUserResult> {
    const { tenantId } = this.scope(auth);

    await this.ensureRoleAssignable(auth, tenantId, dto.role);

    const email =
      dto.email === undefined || dto.email.trim() === '' ? null : dto.email;

    if (email !== null && (await this.userModel.exists({ email }))) {
      throw new ConflictException('A user with this email already exists.');
    }

    const tenant = await this.tenantModel.findById(tenantId).exec();

    if (!tenant) {
      throw new NotFoundException('School not found.');
    }

    const studentProfile = await this.buildProfile(tenantId, dto);

    const password = this.passwordService.generate();

    let user: UserDocument;

    try {
      user = await this.userModel.create({
        tenantId,
        name: dto.name,
        email,
        phone: dto.phone ?? '',
        role: dto.role,
        studentProfile,
        passwordHash: await this.passwordService.hash(password),
        status: 'active',
        passwordChangedAt: new Date(),
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('A user with this email already exists.');
      }

      throw error;
    }

    const sent = await this.sendCredentials(tenant, user, password);

    return {
      user: this.toRecord(user),
      credentials: { email: user.email ?? '', password, sent },
    };
  }

  async update(
    auth: AuthIdentity,
    id: string,
    dto: UpdateUserDto,
  ): Promise<SchoolUserRecord> {
    const { tenantId, actorId } = this.scope(auth);
    const user = await this.findUser(tenantId, id);

    if (dto.role !== undefined && dto.role !== user.role) {
      if (user._id.equals(actorId)) {
        throw new BadRequestException('You cannot change your own role.');
      }

      await this.ensureRoleAssignable(auth, tenantId, dto.role);
      await this.ensureAdminRemains(tenantId, user);
    }

    const clearingEmail = dto.email !== undefined && dto.email.trim() === '';
    const nextEmail =
      dto.email === undefined
        ? (user.email ?? null)
        : clearingEmail
          ? null
          : dto.email;
    const nextRole = dto.role ?? user.role;

    if (nextRole !== 'student' && nextEmail === null) {
      throw new BadRequestException(
        'Email is required for non-student accounts.',
      );
    }

    if (nextEmail !== null && nextEmail !== user.email) {
      if (
        await this.userModel.exists({
          email: nextEmail,
          _id: { $ne: user._id },
        })
      ) {
        throw new ConflictException('A user with this email already exists.');
      }
    }

    const updates: Record<string, unknown> = {};

    if (dto.name !== undefined) {
      updates['name'] = dto.name;
    }

    if (dto.email !== undefined) {
      updates['email'] = nextEmail;
    }

    if (dto.phone !== undefined) {
      updates['phone'] = dto.phone;
    }

    if (dto.role !== undefined) {
      updates['role'] = dto.role;
    }

    if (dto.studentProfile !== undefined) {
      updates['studentProfile'] = await this.buildProfile(tenantId, dto);
    }

    try {
      const updated = await this.userModel
        .findByIdAndUpdate(
          user._id,
          { $set: updates },
          { returnDocument: 'after', runValidators: true },
        )
        .exec();

      if (!updated) {
        throw new NotFoundException('User not found.');
      }

      this.rolePermissions.invalidateUser(user._id.toString());

      return this.toRecord(updated);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('A user with this email already exists.');
      }

      throw error;
    }
  }

  async updateStatus(
    auth: AuthIdentity,
    id: string,
    status: AccountStatus,
  ): Promise<SchoolUserRecord> {
    const { tenantId, actorId } = this.scope(auth);
    const user = await this.findUser(tenantId, id);

    if (status === 'suspended') {
      if (user._id.equals(actorId)) {
        throw new BadRequestException('You cannot suspend your own account.');
      }

      await this.ensureAdminRemains(tenantId, user);
    }

    const updated = await this.userModel
      .findByIdAndUpdate(
        user._id,
        { $set: { status } },
        { returnDocument: 'after' },
      )
      .exec();

    if (!updated) {
      throw new NotFoundException('User not found.');
    }

    if (status === 'suspended') {
      await this.tokensService.revokeAllForSubject(user._id, 'app');
    }

    this.rolePermissions.invalidateUser(user._id.toString());

    return this.toRecord(updated);
  }

  async updateStudentSubjects(
    auth: AuthIdentity,
    id: string,
    dto: UpdateStudentSubjectsDto,
  ): Promise<SchoolUserRecord> {
    const { tenantId } = this.scope(auth);
    const user = await this.findUser(tenantId, id);

    if (user.role !== 'student') {
      throw new BadRequestException(
        'Subjects can only be assigned to student accounts.',
      );
    }

    const scope = await loadStudentProfileScope(
      tenantId,
      this.subjectModel,
      this.mediumModel,
      this.standardModel,
    );

    const uniqueSubjectIds: Types.ObjectId[] = [];
    const seen = new Set<string>();

    for (const rawId of dto.subjectIds) {
      if (!scope.subjectIds.has(rawId)) {
        throw new BadRequestException(
          'subjectIds contains an invalid subject.',
        );
      }

      if (!seen.has(rawId)) {
        seen.add(rawId);
        uniqueSubjectIds.push(new Types.ObjectId(rawId));
      }
    }

    if (dto.mediumId && !scope.mediumIds.has(dto.mediumId)) {
      throw new BadRequestException('mediumId is not a valid medium.');
    }

    if (dto.standardId && !scope.standardIds.has(dto.standardId)) {
      throw new BadRequestException('standardId is not a valid standard.');
    }

    const updateFields: Record<string, unknown> = user.studentProfile
      ? {
          'studentProfile.subjectIds': uniqueSubjectIds,
          ...(!user.studentProfile.mediumId && dto.mediumId
            ? { 'studentProfile.mediumId': new Types.ObjectId(dto.mediumId) }
            : {}),
          ...(!user.studentProfile.standardId && dto.standardId
            ? {
                'studentProfile.standardId': new Types.ObjectId(dto.standardId),
              }
            : {}),
        }
      : {
          studentProfile: {
            subjectIds: uniqueSubjectIds,
            ...(dto.mediumId
              ? { mediumId: new Types.ObjectId(dto.mediumId) }
              : {}),
            ...(dto.standardId
              ? { standardId: new Types.ObjectId(dto.standardId) }
              : {}),
          },
        };

    const updated = await this.userModel
      .findByIdAndUpdate(
        user._id,
        { $set: updateFields },
        { returnDocument: 'after', runValidators: true },
      )
      .exec();

    if (!updated) {
      throw new NotFoundException('User not found.');
    }

    return this.toRecord(updated);
  }

  async resetPassword(
    auth: AuthIdentity,
    id: string,
  ): Promise<GeneratedCredentials> {
    const { tenantId } = this.scope(auth);
    const user = await this.findUser(tenantId, id);
    const tenant = await this.tenantModel.findById(tenantId).exec();

    if (!tenant) {
      throw new NotFoundException('School not found.');
    }

    const password = this.passwordService.generate();
    const passwordHash = await this.passwordService.hash(password);

    await this.userModel
      .updateOne(
        { _id: user._id },
        {
          $set: {
            passwordHash,
            passwordChangedAt: new Date(),
            failedAttempts: 0,
            lockedUntil: null,
          },
        },
      )
      .exec();
    await this.tokensService.revokeAllForSubject(user._id, 'app');
    this.rolePermissions.invalidateUser(user._id.toString());

    const sent = await this.sendCredentials(tenant, user, password);

    return { email: user.email ?? '', password, sent };
  }

  async remove(auth: AuthIdentity, id: string): Promise<void> {
    const { tenantId, actorId } = this.scope(auth);
    const user = await this.findUser(tenantId, id);

    if (user._id.equals(actorId)) {
      throw new BadRequestException('You cannot delete your own account.');
    }

    await this.ensureAdminRemains(tenantId, user);
    await this.tokensService.revokeAllForSubject(user._id, 'app');

    await Promise.all([
      this.refreshTokenModel
        .deleteMany({ subjectId: user._id, subjectType: 'app' })
        .exec(),
      this.passwordResetTokenModel
        .deleteMany({ subjectId: user._id, subjectType: 'app' })
        .exec(),
    ]);
    await this.userModel.deleteOne({ _id: user._id }).exec();
    this.rolePermissions.invalidateUser(user._id.toString());
  }

  private scope(auth: AuthIdentity): ActorScope {
    if (!auth.tenantId || !Types.ObjectId.isValid(auth.tenantId)) {
      throw new UnauthorizedException('Tenant context missing.');
    }

    return {
      tenantId: new Types.ObjectId(auth.tenantId),
      actorId: new Types.ObjectId(auth.id),
    };
  }

  private async findUser(
    tenantId: Types.ObjectId,
    id: string,
  ): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('User not found.');
    }

    const user = await this.userModel.findOne({ _id: id, tenantId }).exec();

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    return user;
  }

  private async ensureAdminRemains(
    tenantId: Types.ObjectId,
    target: UserDocument,
  ): Promise<void> {
    if (target.role !== 'school_admin' || target.status !== 'active') {
      return;
    }

    const others = await this.userModel
      .countDocuments({
        tenantId,
        role: 'school_admin',
        status: 'active',
        _id: { $ne: target._id },
      })
      .exec();

    if (others === 0) {
      throw new BadRequestException(
        'At least one active school admin is required.',
      );
    }
  }

  private async ensureRoleExists(
    tenantId: Types.ObjectId,
    roleKey: string,
  ): Promise<void> {
    const roles = await this.rolePermissions.rolesForTenant(tenantId);

    if (!roles.has(roleKey) && !isBuiltInRole(roleKey)) {
      throw new BadRequestException('Select a valid role.');
    }
  }

  private async ensureRoleAssignable(
    auth: AuthIdentity,
    tenantId: Types.ObjectId,
    roleKey: string,
  ): Promise<void> {
    await this.ensureRoleExists(tenantId, roleKey);

    if (roleKey === 'school_admin' && auth.role !== 'school_admin') {
      throw new BadRequestException(
        'Only a school admin can assign the School admin role.',
      );
    }
  }

  private async buildSummary(
    tenantId: Types.ObjectId,
  ): Promise<SchoolUsersSummary> {
    const rows = await this.userModel
      .aggregate<{
        _id: { role: string; status: AccountStatus };
        count: number;
      }>([
        { $match: { tenantId } },
        {
          $group: {
            _id: { role: '$role', status: '$status' },
            count: { $sum: 1 },
          },
        },
      ])
      .exec();

    const summary: SchoolUsersSummary = {
      totalUsers: 0,
      activeUsers: 0,
      suspendedUsers: 0,
      schoolAdmins: 0,
      teachers: 0,
      staff: 0,
      students: 0,
    };

    const roleKeys: Record<string, keyof SchoolUsersSummary> = {
      school_admin: 'schoolAdmins',
      teacher: 'teachers',
      staff: 'staff',
      student: 'students',
    };

    for (const row of rows) {
      summary.totalUsers += row.count;

      if (row._id.status === 'active') {
        summary.activeUsers += row.count;
      } else {
        summary.suspendedUsers += row.count;
      }

      const key = roleKeys[row._id.role];

      if (key) {
        summary[key] += row.count;
      }
    }

    return summary;
  }

  private async buildProfile(
    tenantId: Types.ObjectId,
    dto: Pick<CreateUserDto | UpdateUserDto, 'studentProfile'>,
  ): Promise<StudentProfileDocumentValue | null> {
    if (dto.studentProfile === undefined) {
      return null;
    }

    const scope = await loadStudentProfileScope(
      tenantId,
      this.subjectModel,
      this.mediumModel,
      this.standardModel,
    );
    const { value, errors } = buildStudentProfile(dto.studentProfile, scope);

    if (errors.length > 0) {
      throw new BadRequestException(errors[0]);
    }

    return value;
  }

  private async sendCredentials(
    tenant: TenantDocument,
    user: UserDocument,
    password: string,
  ): Promise<boolean> {
    if (!user.email) {
      return false;
    }

    const details: CredentialsDetails = {
      to: user.email,
      name: user.name,
      tenantName: tenant.name,
      email: user.email,
      password,
      url: `${this.configService.getOrThrow<string>('mail.appUrl')}/login`,
    };

    try {
      await this.mailService.sendCredentials(details);

      return true;
    } catch (error) {
      this.logger.error(
        `Credentials email to ${details.to} failed for ${tenant.name}.`,
        error instanceof Error ? error.stack : undefined,
      );

      return false;
    }
  }

  private toRecord(user: UserDocument): SchoolUserRecord {
    const createdAt = user.get('createdAt') as Date | undefined;

    return {
      id: user._id.toString(),
      name: user.name,
      email: user.email ?? '',
      phone: user.phone ?? '',
      role: user.role,
      studentProfile: toStudentProfileRecord(user.studentProfile),
      status: user.status,
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      createdAt: (createdAt ?? new Date()).toISOString(),
    };
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

function isBuiltInRole(roleKey: string): roleKey is UserRole {
  return (USER_ROLES as readonly string[]).includes(roleKey);
}
