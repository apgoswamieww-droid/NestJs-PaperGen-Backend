import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../auth/guards/permissions.guard.js';
import { AiQuestionsService } from './ai-questions.service.js';
import type {
  AiGenerationBatchesPage,
  AiGenerationBatchRecord,
  AiQuestionCountsResponse,
  SaveAiBatchResult,
} from './ai-questions.types.js';
import {
  GenerateAiQuestionsDto,
  ListAiBatchesQueryDto,
  RegenerateAiItemDto,
  SaveAiBatchDto,
} from './dto/ai-questions.dto.js';

@Controller('ai-questions')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions('questions.manage')
export class AiQuestionsController {
  constructor(private readonly aiQuestionsService: AiQuestionsService) {}

  @Get('question-counts')
  getQuestionCounts(
    @CurrentUser() auth: AuthIdentity,
  ): Promise<AiQuestionCountsResponse> {
    return this.aiQuestionsService.getQuestionCounts(auth);
  }

  @Post('generate')
  generate(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: GenerateAiQuestionsDto,
  ): Promise<AiGenerationBatchRecord> {
    return this.aiQuestionsService.generate(auth, dto);
  }

  @Get('batches')
  listBatches(
    @CurrentUser() auth: AuthIdentity,
    @Query() query: ListAiBatchesQueryDto,
  ): Promise<AiGenerationBatchesPage> {
    return this.aiQuestionsService.listBatches(auth, query);
  }

  @Get('batches/:batchId')
  getBatch(
    @CurrentUser() auth: AuthIdentity,
    @Param('batchId') batchId: string,
  ): Promise<AiGenerationBatchRecord> {
    return this.aiQuestionsService.getBatch(auth, batchId);
  }

  @Delete('batches/:batchId')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteBatch(
    @CurrentUser() auth: AuthIdentity,
    @Param('batchId') batchId: string,
  ): Promise<void> {
    return this.aiQuestionsService.deleteBatch(auth, batchId);
  }

  @Post('batches/:batchId/items/:draftId/regenerate')
  @HttpCode(HttpStatus.OK)
  regenerateItem(
    @CurrentUser() auth: AuthIdentity,
    @Param('batchId') batchId: string,
    @Param('draftId') draftId: string,
    @Body() dto: RegenerateAiItemDto,
  ): Promise<AiGenerationBatchRecord> {
    return this.aiQuestionsService.regenerateItem(auth, batchId, draftId, dto);
  }

  @Post('batches/:batchId/save')
  @HttpCode(HttpStatus.OK)
  saveBatch(
    @CurrentUser() auth: AuthIdentity,
    @Param('batchId') batchId: string,
    @Body() dto: SaveAiBatchDto,
  ): Promise<SaveAiBatchResult> {
    return this.aiQuestionsService.saveBatch(auth, batchId, dto);
  }
}
