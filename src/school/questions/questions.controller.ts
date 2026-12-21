import {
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
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../auth/guards/permissions.guard.js';
import {
  BulkTranslateQuestionsDto,
  CreateBilingualQuestionDto,
  GenerateTranslationDto,
  MapTargetQueryDto,
  TranslateQuestionDraftDto,
} from './dto/bilingual-question.dto.js';
import { CreateQuestionDto } from './dto/create-question.dto.js';
import { ListQuestionsQueryDto } from './dto/list-questions-query.dto.js';
import { UpdateQuestionDto } from './dto/update-question.dto.js';
import { QuestionsService } from './questions.service.js';
import type {
  BilingualQuestionResult,
  BulkTranslateQuestionsResult,
  CrossMediumTargetMapping,
  QuestionRecord,
  QuestionsPage,
  TranslateQuestionDraftResult,
} from './questions.types.js';

@Controller('questions')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class QuestionsController {
  constructor(private readonly questionsService: QuestionsService) {}

  @Get()
  @RequirePermissions('questions.view')
  list(
    @CurrentUser() auth: AuthIdentity,
    @Query() query: ListQuestionsQueryDto,
  ): Promise<QuestionsPage> {
    return this.questionsService.list(auth, query);
  }

  @Get('map-target')
  @RequirePermissions('questions.view')
  mapTarget(
    @CurrentUser() auth: AuthIdentity,
    @Query() query: MapTargetQueryDto,
  ): Promise<CrossMediumTargetMapping> {
    return this.questionsService.mapTarget(auth, query);
  }

  @Get(':id')
  @RequirePermissions('questions.view')
  get(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<QuestionRecord> {
    return this.questionsService.get(auth, id);
  }

  @Post('figures/upload')
  @RequirePermissions('questions.manage')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  uploadFigure(
    @CurrentUser() auth: AuthIdentity,
    @UploadedFile()
    file:
      { originalname?: string; mimetype?: string; buffer?: Buffer } | undefined,
  ): Promise<{ figureUrl: string }> {
    return this.questionsService.uploadFigure(auth, file);
  }

  @Post('translate-draft')
  @RequirePermissions('questions.manage')
  @HttpCode(HttpStatus.OK)
  translateDraft(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: TranslateQuestionDraftDto,
  ): Promise<TranslateQuestionDraftResult> {
    return this.questionsService.translateDraft(auth, dto);
  }

  @Post('bilingual')
  @RequirePermissions('questions.manage')
  createBilingual(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: CreateBilingualQuestionDto,
  ): Promise<BilingualQuestionResult> {
    return this.questionsService.createBilingual(auth, dto);
  }

  @Post('bulk-translate')
  @RequirePermissions('questions.manage')
  @HttpCode(HttpStatus.OK)
  bulkTranslate(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: BulkTranslateQuestionsDto,
  ): Promise<BulkTranslateQuestionsResult> {
    return this.questionsService.bulkTranslate(auth, dto);
  }

  @Post()
  @RequirePermissions('questions.manage')
  create(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: CreateQuestionDto,
  ): Promise<QuestionRecord> {
    return this.questionsService.create(auth, dto);
  }

  @Post(':id/generate-translation')
  @RequirePermissions('questions.manage')
  generateTranslation(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
    @Body() dto: GenerateTranslationDto,
  ): Promise<QuestionRecord> {
    return this.questionsService.generateTranslation(auth, id, dto);
  }

  @Patch(':id')
  @RequirePermissions('questions.manage')
  @HttpCode(HttpStatus.OK)
  update(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
    @Body() dto: UpdateQuestionDto,
  ): Promise<QuestionRecord> {
    return this.questionsService.update(auth, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('questions.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<void> {
    return this.questionsService.remove(auth, id);
  }

  @Post(':id/restore')
  @RequirePermissions('questions.manage')
  @HttpCode(HttpStatus.OK)
  restore(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<QuestionRecord> {
    return this.questionsService.restore(auth, id);
  }
}

@Controller('questions/figures')
export class QuestionFiguresController {
  constructor(private readonly questionsService: QuestionsService) {}

  @Get(':tenantId/:fileName')
  async streamFigure(
    @Param('tenantId') tenantId: string,
    @Param('fileName') fileName: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.questionsService.readFigure(tenantId, fileName);

    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (file.isSvg) {
      res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    }

    res.send(file.buffer);
  }
}
