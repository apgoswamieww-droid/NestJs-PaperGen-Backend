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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Types } from 'mongoose';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { AdminJwtGuard } from '../../auth/guards/admin-jwt.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import {
  ListTextbooksQueryDto,
  UpdateChaptersMapDto,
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

@Controller('admin/textbooks')
@UseGuards(AdminJwtGuard, RolesGuard)
@Roles('super_admin')
export class AdminTextbooksController {
  constructor(private readonly textbooksService: TextbooksService) {}

  @Get()
  list(@Query() query: ListTextbooksQueryDto): Promise<TextbooksPage> {
    return this.textbooksService.list(
      { isSuperAdmin: true, tenantId: null },
      query,
    );
  }

  @Get(':id')
  get(@Param('id') id: string): Promise<TextbookSummary> {
    return this.textbooksService.getById(id, {
      isSuperAdmin: true,
      tenantId: null,
    });
  }

  @Get(':id/file')
  async download(@Param('id') id: string): Promise<StreamableFile> {
    const file = await this.textbooksService.downloadFile(id, {
      isSuperAdmin: true,
      tenantId: null,
    });

    return new StreamableFile(file.buffer, {
      type: file.mimeType,
      disposition: `inline; filename="${file.fileName}"`,
    });
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 310 * 1024 * 1024 },
    }),
  )
  upload(
    @CurrentUser() admin: AuthIdentity,
    @UploadedFile() file: UploadedPdfFile | undefined,
    @Body() dto: UploadTextbookDto,
  ): Promise<TextbookSummary> {
    if (!file) {
      throw new BadRequestException('PDF file ("file") is required.');
    }

    return this.textbooksService.upload({
      scope: 'platform',
      tenantId: null,
      uploadedByAdminId: Types.ObjectId.isValid(admin.id)
        ? new Types.ObjectId(admin.id)
        : null,
      uploadedByUserId: null,
      fileBuffer: file.buffer,
      fileName: file.originalname,
      mimeType: file.mimetype,
      dto,
    });
  }

  @Patch(':id/chapters')
  updateChapters(
    @Param('id') id: string,
    @Body() dto: UpdateChaptersMapDto,
  ): Promise<TextbookSummary> {
    return this.textbooksService.updateChaptersMap(
      id,
      { isSuperAdmin: true, tenantId: null },
      dto,
    );
  }

  @Post(':id/reprocess')
  @HttpCode(HttpStatus.OK)
  reprocess(@Param('id') id: string): Promise<TextbookSummary> {
    return this.textbooksService.reprocess(id, {
      isSuperAdmin: true,
      tenantId: null,
    });
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string): Promise<void> {
    return this.textbooksService.softDelete(id, {
      isSuperAdmin: true,
      tenantId: null,
    });
  }
}
