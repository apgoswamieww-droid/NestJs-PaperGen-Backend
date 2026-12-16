import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model, type QueryFilter } from 'mongoose';
import type { AuthIdentity } from '../../auth/auth.types.js';
import {
  Blueprint,
  type BlueprintDocument,
  type BlueprintRule,
  type BlueprintSection,
  type BlueprintStatus,
} from '../../schemas/blueprint.schema.js';
import { BloomLevel } from '../../schemas/bloom-level.schema.js';
import { Chapter } from '../../schemas/chapter.schema.js';
import { DifficultyLevel } from '../../schemas/difficulty-level.schema.js';
import { ExamType } from '../../schemas/exam-type.schema.js';
import { Medium } from '../../schemas/medium.schema.js';
import { QuestionType } from '../../schemas/question-type.schema.js';
import { Standard } from '../../schemas/standard.schema.js';
import { Subject } from '../../schemas/subject.schema.js';
import { Topic } from '../../schemas/topic.schema.js';
import { User } from '../../schemas/user.schema.js';
import { BlueprintAvailabilityService } from './blueprint-availability.service.js';
import {
  computeBlueprintMetrics,
  ruleEffectiveMarks,
  ruleRequiredPoolCount,
  type CalculatorLookup,
  validateBlueprintSections,
} from './blueprint-calculator.js';
import type {
  BlueprintAvailabilityReport,
  BlueprintListItem,
  BlueprintRecord,
  BlueprintRuleInput,
  BlueprintSectionInput,
  BlueprintSectionView,
  BlueprintsPage,
  BlueprintSummary,
} from './blueprints.types.js';
import type {
  BlueprintSectionDto,
  CheckBlueprintAvailabilityDto,
  CloneBlueprintDto,
  CreateBlueprintDto,
  ListBlueprintsQueryDto,
  UpdateBlueprintDto,
  UpdateBlueprintStatusDto,
} from './dto/blueprint.dto.js';

interface DisplayLookups extends CalculatorLookup {
  examTypes: Map<string, string>;
  mediums: Map<string, string>;
  standards: Map<string, string>;
  topics: Map<string, string>;
  users: Map<string, string>;
}

@Injectable()
export class BlueprintsService {
  constructor(
    @InjectModel(Blueprint.name)
    private readonly blueprintModel: Model<Blueprint>,
    @InjectModel(ExamType.name)
    private readonly examTypeModel: Model<ExamType>,
    @InjectModel(Medium.name)
    private readonly mediumModel: Model<Medium>,
    @InjectModel(Standard.name)
    private readonly standardModel: Model<Standard>,
    @InjectModel(Subject.name)
    private readonly subjectModel: Model<Subject>,
    @InjectModel(Chapter.name)
    private readonly chapterModel: Model<Chapter>,
    @InjectModel(Topic.name)
    private readonly topicModel: Model<Topic>,
    @InjectModel(QuestionType.name)
    private readonly questionTypeModel: Model<QuestionType>,
    @InjectModel(DifficultyLevel.name)
    private readonly difficultyLevelModel: Model<DifficultyLevel>,
    @InjectModel(BloomLevel.name)
    private readonly bloomLevelModel: Model<BloomLevel>,
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    private readonly availabilityService: BlueprintAvailabilityService,
  ) {}

  async list(
    auth: AuthIdentity,
    query: ListBlueprintsQueryDto,
  ): Promise<BlueprintsPage> {
    const tenantId = this.tenantScope(auth);
    const filter: QueryFilter<Blueprint> = { tenantId, deletedAt: null };

    if (query.search) {
      const rx = new RegExp(escapeRegex(query.search), 'i');

      filter.$or = [{ name: rx }, { code: rx }, { description: rx }];
    }

    if (query.examCategory) {
      filter.examCategory = query.examCategory;
    }

    if (query.examBoardOrTrack) {
      filter.examBoardOrTrack = query.examBoardOrTrack;
    }

    if (query.examTypeId) {
      filter.examTypeId = new Types.ObjectId(query.examTypeId);
    }

    if (query.mediumId) {
      filter.mediumId = new Types.ObjectId(query.mediumId);
    }

    if (query.standardId) {
      filter.standardId = new Types.ObjectId(query.standardId);
    }

    if (query.subjectId) {
      const subId = new Types.ObjectId(query.subjectId);

      filter.$and = [
        ...(filter.$and ?? []),
        {
          $or: [{ subjectId: subId }, { 'sections.subjectId': subId }],
        },
      ];
    }

    if (query.languageMode) {
      filter.languageMode = query.languageMode;
    }

    if (query.status) {
      filter.status = query.status;
    }

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const [docs, total, summary] = await Promise.all([
      this.blueprintModel
        .find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .exec(),
      this.blueprintModel.countDocuments(filter).exec(),
      this.buildSummary(tenantId),
    ]);

    const lookups = await this.loadLookupsForDocs(tenantId, docs);

    return {
      items: docs.map((doc) => this.toListItem(doc, lookups)),
      total,
      page,
      pageSize,
      summary,
    };
  }

  async getById(auth: AuthIdentity, id: string): Promise<BlueprintRecord> {
    const tenantId = this.tenantScope(auth);
    const doc = await this.findBlueprintOrThrow(tenantId, id);
    const lookups = await this.loadLookupsForDocs(tenantId, [doc]);

    return this.toRecord(doc, lookups);
  }

  async create(
    auth: AuthIdentity,
    dto: CreateBlueprintDto,
  ): Promise<BlueprintRecord> {
    const tenantId = this.tenantScope(auth);
    const userId = this.actorObjectId(auth);
    const status: BlueprintStatus = dto.status ?? 'draft';
    const languageMode = dto.languageMode ?? 'single';
    const sections = normalizeSectionsInput(
      dto.sections,
      languageMode === 'bilingual',
    );

    await this.assertValidReferences(tenantId, {
      examTypeId: dto.examTypeId,
      mediumId: dto.mediumId,
      standardId: dto.standardId,
      subjectId: dto.subjectId,
      sections,
    });

    validateBlueprintSections(
      sections,
      dto.totalMarks,
      status,
      dto.passingMarks ?? null,
    );

    const nameKey = dto.name.toLowerCase();
    const duplicate = await this.blueprintModel
      .findOne({
        tenantId,
        nameKey,
        standardId: new Types.ObjectId(dto.standardId),
        deletedAt: null,
      })
      .exec();

    if (duplicate) {
      throw new ConflictException(
        `A blueprint named "${dto.name}" already exists for this standard.`,
      );
    }

    const doc = await this.blueprintModel.create({
      tenantId,
      name: dto.name,
      nameKey,
      code: dto.code?.trim() ?? '',
      description: dto.description?.trim() ?? '',
      examCategory: dto.examCategory ?? 'competitive',
      examBoardOrTrack: dto.examBoardOrTrack ?? 'jee_main',
      examTypeId: new Types.ObjectId(dto.examTypeId),
      mediumId: new Types.ObjectId(dto.mediumId),
      standardId: new Types.ObjectId(dto.standardId),
      subjectId: new Types.ObjectId(dto.subjectId),
      multiSubject: dto.multiSubject ?? false,
      languageMode,
      totalMarks: dto.totalMarks,
      passingMarks: dto.passingMarks ?? null,
      durationMinutes: dto.durationMinutes,
      instructions: (dto.instructions ?? [])
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
      sections: toSectionSubdocs(sections),
      targets: {
        difficulty: dto.targets?.difficulty ?? [],
        bloom: dto.targets?.bloom ?? [],
      },
      status,
      usageCount: 0,
      createdBy: userId,
      updatedBy: userId,
      deletedAt: null,
    });

    const lookups = await this.loadLookupsForDocs(tenantId, [doc]);

    return this.toRecord(doc, lookups);
  }

  async update(
    auth: AuthIdentity,
    id: string,
    dto: UpdateBlueprintDto,
  ): Promise<BlueprintRecord> {
    const tenantId = this.tenantScope(auth);
    const userId = this.actorObjectId(auth);
    const doc = await this.findBlueprintOrThrow(tenantId, id);

    const nextMediumId = dto.mediumId ?? doc.mediumId.toString();
    const nextStandardId = dto.standardId ?? doc.standardId.toString();
    const nextSubjectId = dto.subjectId ?? doc.subjectId.toString();
    const nextExamTypeId = dto.examTypeId ?? doc.examTypeId.toString();
    const nextLanguageMode = dto.languageMode ?? doc.languageMode;
    const nextTotalMarks = dto.totalMarks ?? doc.totalMarks;
    const nextPassingMarks =
      dto.passingMarks !== undefined ? dto.passingMarks : doc.passingMarks;
    const nextStatus = dto.status ?? doc.status;

    const sections = dto.sections
      ? normalizeSectionsInput(dto.sections, nextLanguageMode === 'bilingual')
      : sectionsFromDoc(doc.sections);

    await this.assertValidReferences(tenantId, {
      examTypeId: nextExamTypeId,
      mediumId: nextMediumId,
      standardId: nextStandardId,
      subjectId: nextSubjectId,
      sections,
    });

    validateBlueprintSections(
      sections,
      nextTotalMarks,
      nextStatus,
      nextPassingMarks ?? null,
    );

    if (dto.name !== undefined) {
      const nextNameKey = dto.name.toLowerCase();
      const duplicate = await this.blueprintModel
        .findOne({
          _id: { $ne: doc._id },
          tenantId,
          nameKey: nextNameKey,
          standardId: new Types.ObjectId(nextStandardId),
          deletedAt: null,
        })
        .exec();

      if (duplicate) {
        throw new ConflictException(
          `A blueprint named "${dto.name}" already exists for this standard.`,
        );
      }

      doc.name = dto.name;
      doc.nameKey = nextNameKey;
    }

    if (dto.code !== undefined) doc.code = dto.code.trim();
    if (dto.description !== undefined) doc.description = dto.description.trim();
    if (dto.examCategory !== undefined) doc.examCategory = dto.examCategory;
    if (dto.examBoardOrTrack !== undefined)
      doc.examBoardOrTrack = dto.examBoardOrTrack;
    if (dto.multiSubject !== undefined) doc.multiSubject = dto.multiSubject;

    doc.examTypeId = new Types.ObjectId(nextExamTypeId);
    doc.mediumId = new Types.ObjectId(nextMediumId);
    doc.standardId = new Types.ObjectId(nextStandardId);
    doc.subjectId = new Types.ObjectId(nextSubjectId);
    doc.languageMode = nextLanguageMode;
    doc.totalMarks = nextTotalMarks;
    doc.passingMarks = nextPassingMarks ?? null;

    if (dto.durationMinutes !== undefined)
      doc.durationMinutes = dto.durationMinutes;
    if (dto.instructions !== undefined) {
      doc.instructions = dto.instructions
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    }

    if (dto.sections) {
      doc.sections = toSectionSubdocs(sections);
    }

    if (dto.targets !== undefined) {
      doc.targets = {
        difficulty: dto.targets.difficulty ?? [],
        bloom: dto.targets.bloom ?? [],
      };
    }

    doc.status = nextStatus;
    doc.updatedBy = userId;

    await doc.save();
    const lookups = await this.loadLookupsForDocs(tenantId, [doc]);

    return this.toRecord(doc, lookups);
  }

  async updateStatus(
    auth: AuthIdentity,
    id: string,
    dto: UpdateBlueprintStatusDto,
  ): Promise<BlueprintRecord> {
    const tenantId = this.tenantScope(auth);
    const doc = await this.findBlueprintOrThrow(tenantId, id);
    const sections = sectionsFromDoc(doc.sections);

    validateBlueprintSections(
      sections,
      doc.totalMarks,
      dto.status,
      doc.passingMarks,
    );

    doc.status = dto.status;
    doc.updatedBy = this.actorObjectId(auth);
    await doc.save();

    const lookups = await this.loadLookupsForDocs(tenantId, [doc]);

    return this.toRecord(doc, lookups);
  }

  async clone(
    auth: AuthIdentity,
    id: string,
    dto: CloneBlueprintDto,
  ): Promise<BlueprintRecord> {
    const tenantId = this.tenantScope(auth);
    const userId = this.actorObjectId(auth);
    const source = await this.findBlueprintOrThrow(tenantId, id);

    let targetMediumId = source.mediumId;
    let targetStandardId = source.standardId;
    let targetSubjectId = source.subjectId;
    let sections = sectionsFromDoc(source.sections);

    if (
      dto.targetMediumId &&
      dto.targetMediumId !== source.mediumId.toString()
    ) {
      const targetMedium = await this.mediumModel
        .findOne({
          _id: new Types.ObjectId(dto.targetMediumId),
          tenantId,
          deletedAt: null,
        })
        .exec();

      if (!targetMedium) {
        throw new BadRequestException('Target medium not found.');
      }

      const sourceStd = await this.standardModel
        .findOne({ _id: source.standardId, tenantId, deletedAt: null })
        .lean()
        .exec();

      const targetStd = sourceStd?.equivalenceKey
        ? await this.standardModel
            .findOne({
              tenantId,
              mediumId: targetMedium._id,
              equivalenceKey: sourceStd.equivalenceKey,
              deletedAt: null,
            })
            .lean()
            .exec()
        : null;

      const fallbackStd =
        targetStd ??
        (sourceStd
          ? await this.standardModel
              .findOne({
                tenantId,
                mediumId: targetMedium._id,
                order: sourceStd.order,
                deletedAt: null,
              })
              .lean()
              .exec()
          : null);

      if (!fallbackStd) {
        throw new BadRequestException(
          'Could not find a matching Standard in the target medium.',
        );
      }

      targetMediumId = targetMedium._id;
      targetStandardId = fallbackStd._id;

      const mapSubjectToTarget = async (
        srcSubId: Types.ObjectId,
      ): Promise<Types.ObjectId | null> => {
        const srcSub = await this.subjectModel
          .findOne({ _id: srcSubId, tenantId, deletedAt: null })
          .lean()
          .exec();

        if (!srcSub) return null;

        if (srcSub.equivalenceKey) {
          const matched = await this.subjectModel
            .findOne({
              tenantId,
              standardId: targetStandardId,
              equivalenceKey: srcSub.equivalenceKey,
              deletedAt: null,
            })
            .lean()
            .exec();

          if (matched) return matched._id;
        }

        const byOrder = await this.subjectModel
          .findOne({
            tenantId,
            standardId: targetStandardId,
            order: srcSub.order,
            deletedAt: null,
          })
          .lean()
          .exec();

        return byOrder?._id ?? null;
      };

      const mappedPrimarySub = await mapSubjectToTarget(source.subjectId);

      if (!mappedPrimarySub) {
        throw new BadRequestException(
          'Could not find matching Subject in target medium. Ensure equivalenceKey or order matches.',
        );
      }

      targetSubjectId = mappedPrimarySub;

      const mappedSections: BlueprintSectionInput[] = [];

      for (const sec of sections) {
        let nextSecSubId: string | null = null;

        if (sec.subjectId) {
          const mappedSecSub = await mapSubjectToTarget(
            new Types.ObjectId(sec.subjectId),
          );

          nextSecSubId = mappedSecSub?.toString() ?? null;
        }

        const effectiveTargetSubId = new Types.ObjectId(
          nextSecSubId ?? targetSubjectId.toString(),
        );
        const mappedRules: BlueprintRuleInput[] = [];

        for (const rule of sec.rules) {
          let nextChapterIds: string[] = [];

          if (rule.chapterIds.length > 0) {
            const srcChapters = await this.chapterModel
              .find({
                _id: {
                  $in: rule.chapterIds.map((cid) => new Types.ObjectId(cid)),
                },
                tenantId,
                deletedAt: null,
              })
              .lean()
              .exec();
            const targetChapters = await this.chapterModel
              .find({
                subjectId: effectiveTargetSubId,
                tenantId,
                deletedAt: null,
              })
              .lean()
              .exec();

            nextChapterIds = srcChapters
              .map((srcCh) => {
                const byEq = srcCh.equivalenceKey
                  ? targetChapters.find(
                      (tc) => tc.equivalenceKey === srcCh.equivalenceKey,
                    )
                  : undefined;
                const byOrder = targetChapters.find(
                  (tc) => tc.order === srcCh.order,
                );

                return (byEq ?? byOrder)?._id.toString() ?? null;
              })
              .filter((cid): cid is string => cid !== null);
          }

          mappedRules.push({
            ...rule,
            chapterIds: nextChapterIds,
            topicIds: [],
          });
        }

        mappedSections.push({
          ...sec,
          subjectId: nextSecSubId,
          rules: mappedRules,
        });
      }

      sections = mappedSections;
    }

    const baseName = dto.name?.trim() || `${source.name} (Copy)`;
    let finalName = baseName;
    let suffix = 2;

    while (
      await this.blueprintModel
        .exists({
          tenantId,
          nameKey: finalName.toLowerCase(),
          standardId: targetStandardId,
          deletedAt: null,
        })
        .exec()
    ) {
      finalName = `${baseName} ${suffix}`;
      suffix += 1;
    }

    const cloned = await this.blueprintModel.create({
      tenantId,
      name: finalName,
      nameKey: finalName.toLowerCase(),
      code: source.code ? `${source.code}-COPY` : '',
      description: source.description,
      examCategory: source.examCategory,
      examBoardOrTrack: source.examBoardOrTrack,
      examTypeId: dto.examTypeId
        ? new Types.ObjectId(dto.examTypeId)
        : source.examTypeId,
      mediumId: targetMediumId,
      standardId: targetStandardId,
      subjectId: targetSubjectId,
      multiSubject: source.multiSubject,
      languageMode: source.languageMode,
      totalMarks: source.totalMarks,
      passingMarks: source.passingMarks,
      durationMinutes: source.durationMinutes,
      instructions: [...source.instructions],
      sections: toSectionSubdocs(sections),
      targets: source.targets,
      status: 'draft',
      usageCount: 0,
      createdBy: userId,
      updatedBy: userId,
      deletedAt: null,
    });

    const lookups = await this.loadLookupsForDocs(tenantId, [cloned]);

    return this.toRecord(cloned, lookups);
  }

  async checkDraftAvailability(
    auth: AuthIdentity,
    dto: CheckBlueprintAvailabilityDto,
  ): Promise<BlueprintAvailabilityReport> {
    const tenantId = this.tenantScope(auth);
    const languageMode = dto.languageMode ?? 'single';
    const sections = normalizeSectionsInput(
      dto.sections,
      languageMode === 'bilingual',
    );

    return this.availabilityService.checkAvailability(tenantId, {
      mediumId: dto.mediumId,
      subjectId: dto.subjectId,
      languageMode,
      sections,
    });
  }

  async getSavedAvailability(
    auth: AuthIdentity,
    id: string,
  ): Promise<BlueprintAvailabilityReport> {
    const tenantId = this.tenantScope(auth);
    const doc = await this.findBlueprintOrThrow(tenantId, id);

    return this.availabilityService.checkAvailability(tenantId, {
      mediumId: doc.mediumId.toString(),
      subjectId: doc.subjectId.toString(),
      languageMode: doc.languageMode,
      sections: sectionsFromDoc(doc.sections),
    });
  }

  async softDelete(auth: AuthIdentity, id: string): Promise<void> {
    const tenantId = this.tenantScope(auth);
    const doc = await this.findBlueprintOrThrow(tenantId, id);

    doc.deletedAt = new Date();
    doc.status = 'inactive';
    doc.updatedBy = this.actorObjectId(auth);
    await doc.save();
  }

  private async assertValidReferences(
    tenantId: Types.ObjectId,
    input: {
      examTypeId: string;
      mediumId: string;
      standardId: string;
      subjectId: string;
      sections: BlueprintSectionInput[];
    },
  ): Promise<void> {
    const [examType, medium, standard, primarySubject] = await Promise.all([
      this.examTypeModel
        .findOne({
          _id: new Types.ObjectId(input.examTypeId),
          tenantId,
          deletedAt: null,
        })
        .exec(),
      this.mediumModel
        .findOne({
          _id: new Types.ObjectId(input.mediumId),
          tenantId,
          deletedAt: null,
        })
        .exec(),
      this.standardModel
        .findOne({
          _id: new Types.ObjectId(input.standardId),
          tenantId,
          deletedAt: null,
        })
        .exec(),
      this.subjectModel
        .findOne({
          _id: new Types.ObjectId(input.subjectId),
          tenantId,
          deletedAt: null,
        })
        .exec(),
    ]);

    if (!examType)
      throw new BadRequestException('Selected Exam Type not found.');
    if (!medium) throw new BadRequestException('Selected Medium not found.');
    if (!standard || standard.mediumId.toString() !== medium._id.toString()) {
      throw new BadRequestException(
        'Selected Standard does not belong to the chosen Medium.',
      );
    }

    if (
      !primarySubject ||
      primarySubject.standardId.toString() !== standard._id.toString()
    ) {
      throw new BadRequestException(
        'Selected Subject does not belong to the chosen Standard.',
      );
    }

    const sectionSubIds = input.sections
      .map((s) => s.subjectId)
      .filter((id): id is string => Boolean(id));

    if (sectionSubIds.length > 0) {
      const validSubs = await this.subjectModel
        .find({
          _id: { $in: sectionSubIds.map((id) => new Types.ObjectId(id)) },
          tenantId,
          standardId: standard._id,
          deletedAt: null,
        })
        .select('_id')
        .lean()
        .exec();

      if (validSubs.length !== new Set(sectionSubIds).size) {
        throw new BadRequestException(
          'All section subjects must belong to the selected Standard.',
        );
      }
    }

    const allTypeIds = Array.from(
      new Set(
        input.sections.flatMap((sec) => sec.rules.map((r) => r.questionTypeId)),
      ),
    );

    if (allTypeIds.length > 0) {
      const foundTypes = await this.questionTypeModel
        .countDocuments({
          _id: { $in: allTypeIds.map((id) => new Types.ObjectId(id)) },
          tenantId,
          deletedAt: null,
        })
        .exec();

      if (foundTypes !== allTypeIds.length) {
        throw new BadRequestException(
          'One or more Question Types are invalid for this school.',
        );
      }
    }
  }

  private async findBlueprintOrThrow(
    tenantId: Types.ObjectId,
    id: string,
  ): Promise<BlueprintDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Blueprint not found.');
    }

    const doc = await this.blueprintModel
      .findOne({
        _id: new Types.ObjectId(id),
        tenantId,
        deletedAt: null,
      })
      .exec();

    if (!doc) {
      throw new NotFoundException('Blueprint not found.');
    }

    return doc;
  }

  private async buildSummary(
    tenantId: Types.ObjectId,
  ): Promise<BlueprintSummary> {
    const rows = await this.blueprintModel
      .aggregate<{
        _id: { status: BlueprintStatus; cat: string };
        count: number;
      }>([
        { $match: { tenantId, deletedAt: null } },
        {
          $group: {
            _id: { status: '$status', cat: '$examCategory' },
            count: { $sum: 1 },
          },
        },
      ])
      .exec();

    const summary: BlueprintSummary = {
      total: 0,
      active: 0,
      draft: 0,
      inactive: 0,
      competitive: 0,
      board: 0,
    };

    for (const row of rows) {
      summary.total += row.count;
      if (row._id.status === 'active') summary.active += row.count;
      if (row._id.status === 'draft') summary.draft += row.count;
      if (row._id.status === 'inactive') summary.inactive += row.count;
      if (row._id.cat === 'competitive') summary.competitive += row.count;
      if (row._id.cat === 'board') summary.board += row.count;
    }

    return summary;
  }

  private async loadLookupsForDocs(
    tenantId: Types.ObjectId,
    docs: BlueprintDocument[],
  ): Promise<DisplayLookups> {
    const subjectIds = new Set<string>();
    const chapterIds = new Set<string>();
    const topicIds = new Set<string>();
    const userIds = new Set<string>();

    for (const doc of docs) {
      subjectIds.add(doc.subjectId.toString());
      if (doc.createdBy) userIds.add(doc.createdBy.toString());
      if (doc.updatedBy) userIds.add(doc.updatedBy.toString());

      for (const sec of doc.sections) {
        if (sec.subjectId) subjectIds.add(sec.subjectId.toString());
        for (const r of sec.rules) {
          for (const ch of r.chapterIds) chapterIds.add(ch.toString());
          for (const tp of r.topicIds) topicIds.add(tp.toString());
        }
      }
    }

    const [
      examTypes,
      mediums,
      standards,
      subjects,
      chapters,
      topics,
      questionTypes,
      difficulties,
      blooms,
      users,
    ] = await Promise.all([
      this.examTypeModel
        .find({ tenantId, deletedAt: null })
        .select('name')
        .lean()
        .exec(),
      this.mediumModel
        .find({ tenantId, deletedAt: null })
        .select('name')
        .lean()
        .exec(),
      this.standardModel
        .find({ tenantId, deletedAt: null })
        .select('name')
        .lean()
        .exec(),
      this.subjectModel
        .find({
          _id: {
            $in: Array.from(subjectIds).map((id) => new Types.ObjectId(id)),
          },
          tenantId,
        })
        .select('name')
        .lean()
        .exec(),
      chapterIds.size > 0
        ? this.chapterModel
            .find({
              _id: {
                $in: Array.from(chapterIds).map((id) => new Types.ObjectId(id)),
              },
              tenantId,
            })
            .select('name')
            .lean()
            .exec()
        : Promise.resolve([]),
      topicIds.size > 0
        ? this.topicModel
            .find({
              _id: {
                $in: Array.from(topicIds).map((id) => new Types.ObjectId(id)),
              },
              tenantId,
            })
            .select('name')
            .lean()
            .exec()
        : Promise.resolve([]),
      this.questionTypeModel
        .find({ tenantId, deletedAt: null })
        .select('name')
        .lean()
        .exec(),
      this.difficultyLevelModel
        .find({ tenantId, deletedAt: null })
        .select('name')
        .lean()
        .exec(),
      this.bloomLevelModel
        .find({ tenantId, deletedAt: null })
        .select('name')
        .lean()
        .exec(),
      userIds.size > 0
        ? this.userModel
            .find({
              _id: {
                $in: Array.from(userIds).map((id) => new Types.ObjectId(id)),
              },
              tenantId,
            })
            .select('name')
            .lean()
            .exec()
        : Promise.resolve([]),
    ]);

    return {
      examTypes: new Map(examTypes.map((e) => [e._id.toString(), e.name])),
      mediums: new Map(mediums.map((m) => [m._id.toString(), m.name])),
      standards: new Map(standards.map((s) => [s._id.toString(), s.name])),
      subjects: new Map(subjects.map((s) => [s._id.toString(), s.name])),
      chapters: new Map(chapters.map((c) => [c._id.toString(), c.name])),
      topics: new Map(topics.map((t) => [t._id.toString(), t.name])),
      questionTypes: new Map(
        questionTypes.map((q) => [q._id.toString(), q.name]),
      ),
      difficultyLevels: new Map(
        difficulties.map((d) => [d._id.toString(), d.name]),
      ),
      bloomLevels: new Map(blooms.map((b) => [b._id.toString(), b.name])),
      users: new Map(users.map((u) => [u._id.toString(), u.name])),
    };
  }

  private toListItem(
    doc: BlueprintDocument,
    lookups: DisplayLookups,
  ): BlueprintListItem {
    const sections = sectionsFromDoc(doc.sections);
    const metrics = computeBlueprintMetrics(
      sections,
      doc.totalMarks,
      doc.subjectId.toString(),
      lookups,
    );

    return {
      id: doc._id.toString(),
      name: doc.name,
      code: doc.code,
      examCategory: doc.examCategory,
      examBoardOrTrack: doc.examBoardOrTrack,
      examTypeId: doc.examTypeId.toString(),
      examTypeName: lookups.examTypes.get(doc.examTypeId.toString()) ?? 'Exam',
      mediumId: doc.mediumId.toString(),
      mediumName: lookups.mediums.get(doc.mediumId.toString()) ?? 'Medium',
      standardId: doc.standardId.toString(),
      standardName:
        lookups.standards.get(doc.standardId.toString()) ?? 'Standard',
      subjectId: doc.subjectId.toString(),
      subjectName: lookups.subjects.get(doc.subjectId.toString()) ?? 'Subject',
      multiSubject: doc.multiSubject,
      languageMode: doc.languageMode,
      totalMarks: doc.totalMarks,
      passingMarks: doc.passingMarks,
      durationMinutes: doc.durationMinutes,
      sectionCount: sections.length,
      computedTotalMarks: metrics.computedTotalMarks,
      marksBalanced: metrics.marksBalanced,
      totalPaperQuestions: metrics.totalPaperQuestions,
      totalAttemptableQuestions: metrics.totalAttemptableQuestions,
      hasNegativeMarking: metrics.hasNegativeMarking,
      markingSummary: metrics.markingSummary,
      status: doc.status,
      usageCount: doc.usageCount,
      updatedAt:
        (
          doc as BlueprintDocument & { updatedAt?: Date }
        ).updatedAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  private toRecord(
    doc: BlueprintDocument,
    lookups: DisplayLookups,
  ): BlueprintRecord {
    const sectionsInput = sectionsFromDoc(doc.sections);
    const metrics = computeBlueprintMetrics(
      sectionsInput,
      doc.totalMarks,
      doc.subjectId.toString(),
      lookups,
    );

    const sectionsView: BlueprintSectionView[] = sectionsInput.map((sec) => {
      const rules = sec.rules.map((r) => ({
        ...r,
        questionTypeName:
          lookups.questionTypes.get(r.questionTypeId) ?? 'Question Type',
        chapterNames: r.chapterIds.map(
          (cid) => lookups.chapters.get(cid) ?? 'Chapter',
        ),
        topicNames: r.topicIds.map((tid) => lookups.topics.get(tid) ?? 'Topic'),
        difficultyLevelName: r.difficultyLevelId
          ? (lookups.difficultyLevels.get(r.difficultyLevelId) ?? null)
          : null,
        bloomLevelName: r.bloomLevelId
          ? (lookups.bloomLevels.get(r.bloomLevelId) ?? null)
          : null,
        effectiveMarks: ruleEffectiveMarks(r),
        requiredPoolCount: ruleRequiredPoolCount(r),
      }));

      return {
        ...sec,
        subjectName: sec.subjectId
          ? (lookups.subjects.get(sec.subjectId) ?? null)
          : null,
        totalQuestions: rules.reduce((sum, r) => sum + r.questionCount, 0),
        attemptableQuestions: rules.reduce((sum, r) => sum + r.attemptCount, 0),
        effectiveMarks:
          Math.round(
            rules.reduce((sum, r) => sum + r.effectiveMarks, 0) * 100,
          ) / 100,
        rules,
      };
    });

    const listBase = this.toListItem(doc, lookups);
    const createdBy = doc.createdBy?.toString() ?? null;
    const updatedBy = doc.updatedBy?.toString() ?? null;

    return {
      ...listBase,
      description: doc.description,
      instructions: doc.instructions,
      sections: sectionsView,
      targets: {
        difficulty: doc.targets?.difficulty ?? [],
        bloom: doc.targets?.bloom ?? [],
      },
      metrics,
      createdBy,
      createdByName: createdBy ? (lookups.users.get(createdBy) ?? null) : null,
      updatedBy,
      updatedByName: updatedBy ? (lookups.users.get(updatedBy) ?? null) : null,
      createdAt:
        (
          doc as BlueprintDocument & { createdAt?: Date }
        ).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  private tenantScope(auth: AuthIdentity): Types.ObjectId {
    if (!auth.tenantId || !Types.ObjectId.isValid(auth.tenantId)) {
      throw new UnauthorizedException('School tenant context is required.');
    }

    return new Types.ObjectId(auth.tenantId);
  }

  private actorObjectId(auth: AuthIdentity): Types.ObjectId | null {
    return Types.ObjectId.isValid(auth.id) ? new Types.ObjectId(auth.id) : null;
  }
}

function normalizeSectionsInput(
  sections: BlueprintSectionDto[],
  defaultBilingualPair: boolean,
): BlueprintSectionInput[] {
  return [...sections]
    .sort((a, b) => a.order - b.order)
    .map((sec, sIdx) => ({
      sectionKey: sec.sectionKey.trim(),
      title: sec.title.trim(),
      instructions: sec.instructions?.trim() ?? '',
      order: sIdx + 1,
      subjectId: sec.subjectId ?? null,
      choiceMode: sec.choiceMode,
      rules: [...sec.rules]
        .sort((a, b) => a.order - b.order)
        .map((rule, rIdx) => ({
          ruleId: rule.ruleId.trim(),
          order: rIdx + 1,
          questionTypeId: rule.questionTypeId,
          questionCount: rule.questionCount,
          attemptCount:
            sec.choiceMode === 'attempt_any_n'
              ? rule.attemptCount
              : rule.questionCount,
          marksPerQuestion: rule.marksPerQuestion,
          negativeMarksPerQuestion: rule.negativeMarksPerQuestion ?? 0,
          partialMarking: rule.partialMarking ?? false,
          hasInternalOr:
            sec.choiceMode === 'internal_or_pairs'
              ? true
              : (rule.hasInternalOr ?? false),
          chapterIds: Array.from(new Set(rule.chapterIds ?? [])),
          topicIds: Array.from(new Set(rule.topicIds ?? [])),
          difficultyLevelId: rule.difficultyLevelId ?? null,
          bloomLevelId: rule.bloomLevelId ?? null,
          requireBilingualPair:
            rule.requireBilingualPair ?? defaultBilingualPair,
          notes: rule.notes?.trim() ?? '',
        })),
    }));
}

function sectionsFromDoc(
  sections: BlueprintSection[],
): BlueprintSectionInput[] {
  return sections.map((sec) => ({
    sectionKey: sec.sectionKey,
    title: sec.title,
    instructions: sec.instructions,
    order: sec.order,
    subjectId: sec.subjectId ? sec.subjectId.toString() : null,
    choiceMode: sec.choiceMode,
    rules: sec.rules.map((r: BlueprintRule) => ({
      ruleId: r.ruleId,
      order: r.order,
      questionTypeId: r.questionTypeId.toString(),
      questionCount: r.questionCount,
      attemptCount: r.attemptCount,
      marksPerQuestion: r.marksPerQuestion,
      negativeMarksPerQuestion: r.negativeMarksPerQuestion ?? 0,
      partialMarking: r.partialMarking ?? false,
      hasInternalOr: r.hasInternalOr ?? false,
      chapterIds: r.chapterIds.map((c) => c.toString()),
      topicIds: r.topicIds.map((t) => t.toString()),
      difficultyLevelId: r.difficultyLevelId
        ? r.difficultyLevelId.toString()
        : null,
      bloomLevelId: r.bloomLevelId ? r.bloomLevelId.toString() : null,
      requireBilingualPair: r.requireBilingualPair ?? false,
      notes: r.notes ?? '',
    })),
  }));
}

function toSectionSubdocs(
  sections: BlueprintSectionInput[],
): BlueprintSection[] {
  return sections.map((sec) => ({
    sectionKey: sec.sectionKey,
    title: sec.title,
    instructions: sec.instructions,
    order: sec.order,
    subjectId: sec.subjectId ? new Types.ObjectId(sec.subjectId) : null,
    choiceMode: sec.choiceMode,
    rules: sec.rules.map((r) => ({
      ruleId: r.ruleId,
      order: r.order,
      questionTypeId: new Types.ObjectId(r.questionTypeId),
      questionCount: r.questionCount,
      attemptCount: r.attemptCount,
      marksPerQuestion: r.marksPerQuestion,
      negativeMarksPerQuestion: r.negativeMarksPerQuestion,
      partialMarking: r.partialMarking,
      hasInternalOr: r.hasInternalOr,
      chapterIds: r.chapterIds.map((c) => new Types.ObjectId(c)),
      topicIds: r.topicIds.map((t) => new Types.ObjectId(t)),
      difficultyLevelId: r.difficultyLevelId
        ? new Types.ObjectId(r.difficultyLevelId)
        : null,
      bloomLevelId: r.bloomLevelId ? new Types.ObjectId(r.bloomLevelId) : null,
      requireBilingualPair: r.requireBilingualPair,
      notes: r.notes,
    })),
  }));
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
