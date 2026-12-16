import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Types } from 'mongoose';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../auth/guards/permissions.guard.js';
import { StorageAdapterService } from '../../storage/storage-adapter.service.js';
import type {
  StorageConnectionTestResult,
  TenantStorageSettingsView,
} from '../../storage/storage.types.js';
import {
  ListTextbooksQueryDto,
  TestTenantStorageDto,
  UpdateChaptersMapDto,
  UpdateTenantStorageDto,
  UploadTextbookDto,
} from '../../textbooks/dto/textbooks.dto.js';
import { TextbooksService } from '../../textbooks/textbooks.service.js';
import type {
  TextbooksPage,
  TextbookSummary,
} from '../../textbooks/textbooks.types.js';

interface UploadedPdfFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

@Controller('textbooks')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SchoolTextbooksController {
  constructor(
    private readonly textbooksService: TextbooksService,
    private readonly storage: StorageAdapterService,
  ) {}

  @Get('storage')
  @RequirePermissions('settings.manage')
  getStorage(
    @CurrentUser() auth: AuthIdentity,
  ): Promise<TenantStorageSettingsView> {
    return this.storage.getTenantStorageView(this.tenantObjectId(auth));
  }

  @Patch('storage')
  @RequirePermissions('settings.manage')
  updateStorage(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: UpdateTenantStorageDto,
  ): Promise<TenantStorageSettingsView> {
    return this.storage.updateTenantStorageConfig(
      this.tenantObjectId(auth),
      dto,
    );
  }

  @Post('storage/test')
  @RequirePermissions('settings.manage')
  @HttpCode(HttpStatus.OK)
  async testStorage(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: TestTenantStorageDto,
  ): Promise<StorageConnectionTestResult> {
    const creds = await this.storage.resolveTenantRawCredentials(
      this.tenantObjectId(auth),
      dto,
    );

    return this.storage.testConnection(creds);
  }

  @Get()
  @RequirePermissions('masters.view')
  list(
    @CurrentUser() auth: AuthIdentity,
    @Query() query: ListTextbooksQueryDto,
  ): Promise<TextbooksPage> {
    return this.textbooksService.list(
      { isSuperAdmin: false, tenantId: this.tenantObjectId(auth) },
      query,
    );
  }

  @Get(':id')
  @RequirePermissions('masters.view')
  get(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<TextbookSummary> {
    return this.textbooksService.getById(id, {
      isSuperAdmin: false,
      tenantId: this.tenantObjectId(auth),
    });
  }

  @Get(':id/file')
  @RequirePermissions('masters.view')
  async download(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<StreamableFile> {
    const file = await this.textbooksService.downloadFile(id, {
      isSuperAdmin: false,
      tenantId: this.tenantObjectId(auth),
    });

    return new StreamableFile(file.buffer, {
      type: file.mimeType,
      disposition: `inline; filename="${file.fileName}"`,
    });
  }

  @Post('upload')
  @RequirePermissions('masters.manage')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 310 * 1024 * 1024 },
    }),
  )
  upload(
    @CurrentUser() auth: AuthIdentity,
    @UploadedFile() file: UploadedPdfFile | undefined,
    @Body() dto: UploadTextbookDto,
  ): Promise<TextbookSummary> {
    if (!file) {
      throw new BadRequestException('PDF file ("file") is required.');
    }

    const tenantId = this.tenantObjectId(auth);

    return this.textbooksService.upload({
      scope: 'school',
      tenantId,
      uploadedByAdminId: null,
      uploadedByUserId: Types.ObjectId.isValid(auth.id)
        ? new Types.ObjectId(auth.id)
        : null,
      fileBuffer: file.buffer,
      fileName: file.originalname,
      mimeType: file.mimetype,
      dto,
    });
  }

  @Patch(':id/chapters')
  @RequirePermissions('masters.manage')
  updateChapters(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
    @Body() dto: UpdateChaptersMapDto,
  ): Promise<TextbookSummary> {
    return this.textbooksService.updateChaptersMap(
      id,
      { isSuperAdmin: false, tenantId: this.tenantObjectId(auth) },
      dto,
    );
  }

  @Post(':id/reprocess')
  @RequirePermissions('masters.manage')
  @HttpCode(HttpStatus.OK)
  reprocess(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<TextbookSummary> {
    return this.textbooksService.reprocess(id, {
      isSuperAdmin: false,
      tenantId: this.tenantObjectId(auth),
    });
  }

  @Delete(':id')
  @RequirePermissions('masters.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<void> {
    return this.textbooksService.softDelete(id, {
      isSuperAdmin: false,
      tenantId: this.tenantObjectId(auth),
    });
  }

  private tenantObjectId(auth: AuthIdentity): Types.ObjectId {
    if (!auth.tenantId || !Types.ObjectId.isValid(auth.tenantId)) {
      throw new UnauthorizedException('School access token is required.');
    }

    return new Types.ObjectId(auth.tenantId);
  }
}
