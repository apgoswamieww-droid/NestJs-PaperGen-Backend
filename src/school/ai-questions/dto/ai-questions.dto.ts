import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  AI_GENERATION_MODES,
  type AiGenerationMode,
} from '../../../schemas/ai-generation-batch.schema.js';
import {
  QUESTION_STATUSES,
  type QuestionStatus,
} from '../../../schemas/question.schema.js';
import { QuestionOptionDto } from '../../questions/dto/create-question.dto.js';
import { MAX_QUESTION_OPTIONS } from '../../questions/question-options.js';

export const AI_BATCH_PAGE_SIZES = [10, 20, 50] as const;

function trimmed({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function blankToUndefined({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }

  const text = value.trim();

  return text === '' ? undefined : text;
}

export class GenerateAiQuestionsDto {
  @IsIn(AI_GENERATION_MODES)
  mode: AiGenerationMode = 'syllabus';

  @IsMongoId()
  chapterId: string;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: GenerateAiQuestionsDto) =>
      dto.topicId !== undefined && dto.topicId !== null,
  )
  @IsMongoId()
  topicId?: string | null;

  @IsMongoId()
  questionTypeId: string;

  @IsMongoId()
  difficultyLevelId: string;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: GenerateAiQuestionsDto) =>
      dto.bloomLevelId !== undefined && dto.bloomLevelId !== null,
  )
  @IsMongoId()
  bloomLevelId?: string | null;

  @IsInt()
  @Min(5)
  @Max(15)
  count: number = 5;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(1500)
  customPrompt?: string;

  @Transform(trimmed)
  @ValidateIf((dto: GenerateAiQuestionsDto) => dto.mode === 'context')
  @IsString()
  @MinLength(20)
  @MaxLength(12000)
  contextText?: string;

  @Transform(blankToUndefined)
  @ValidateIf((dto: GenerateAiQuestionsDto) => dto.mode === 'variation')
  @IsMongoId()
  sourceQuestionId?: string | null;

  @Transform(blankToUndefined)
  @ValidateIf((dto: GenerateAiQuestionsDto) => dto.mode === 'textbook_rag')
  @IsMongoId()
  textbookId?: string | null;

  @ValidateIf(
    (dto: GenerateAiQuestionsDto) =>
      dto.ragChapterOrder !== undefined && dto.ragChapterOrder !== null,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  ragChapterOrder?: number | null;

  @ValidateIf(
    (dto: GenerateAiQuestionsDto) =>
      dto.ragPageStart !== undefined && dto.ragPageStart !== null,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  ragPageStart?: number | null;

  @ValidateIf(
    (dto: GenerateAiQuestionsDto) =>
      dto.ragPageEnd !== undefined && dto.ragPageEnd !== null,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  ragPageEnd?: number | null;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  ragQuery?: string;

  @IsOptional()
  @IsBoolean()
  includeBilingual?: boolean;

  @IsOptional()
  @IsBoolean()
  includeDiagrams?: boolean;

  @Transform(blankToUndefined)
  @ValidateIf((dto: GenerateAiQuestionsDto) => dto.mode === 'figure_vision')
  @IsString()
  @MaxLength(500)
  figureUrl?: string | null;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: GenerateAiQuestionsDto) =>
      dto.targetChapterId !== undefined && dto.targetChapterId !== null,
  )
  @IsMongoId()
  targetChapterId?: string | null;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: GenerateAiQuestionsDto) =>
      dto.targetTopicId !== undefined && dto.targetTopicId !== null,
  )
  @IsMongoId()
  targetTopicId?: string | null;
}

export class RegenerateAiItemDto {
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(1500)
  customPrompt?: string;

  @IsOptional()
  @IsBoolean()
  includeBilingual?: boolean;

  @IsOptional()
  @IsBoolean()
  includeDiagrams?: boolean;
}

export class DraftTranslationPayloadDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  text: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_QUESTION_OPTIONS)
  @ValidateNested({ each: true })
  @Type(() => QuestionOptionDto)
  options?: QuestionOptionDto[];

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  answer?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  explanation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  figureUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(24000)
  figureSvg?: string | null;
}

export class SaveAiBatchItemDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  draftId: string;

  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  text: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_QUESTION_OPTIONS)
  @ValidateNested({ each: true })
  @Type(() => QuestionOptionDto)
  options?: QuestionOptionDto[];

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  answer?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  explanation?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  figureUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(24000)
  figureSvg?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => DraftTranslationPayloadDto)
  translated?: DraftTranslationPayloadDto | null;
}

export class SaveAiBatchDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(15)
  @ValidateNested({ each: true })
  @Type(() => SaveAiBatchItemDto)
  items: SaveAiBatchItemDto[];

  @IsOptional()
  @IsIn(QUESTION_STATUSES)
  status?: QuestionStatus;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(160)
  source?: string;

  @IsOptional()
  @IsBoolean()
  includeBilingual?: boolean;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: SaveAiBatchDto) =>
      dto.targetChapterId !== undefined && dto.targetChapterId !== null,
  )
  @IsMongoId()
  targetChapterId?: string | null;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: SaveAiBatchDto) =>
      dto.targetTopicId !== undefined && dto.targetTopicId !== null,
  )
  @IsMongoId()
  targetTopicId?: string | null;
}

export class ListAiBatchesQueryDto {
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsIn(AI_BATCH_PAGE_SIZES)
  pageSize: number = 10;
}
