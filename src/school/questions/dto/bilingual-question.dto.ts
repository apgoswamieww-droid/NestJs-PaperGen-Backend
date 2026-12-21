import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  QUESTION_LANGUAGES,
  QUESTION_STATUSES,
  TRANSLATION_STATUSES,
  type QuestionLanguage,
  type QuestionStatus,
  type TranslationStatus,
} from '../../../schemas/question.schema.js';
import { MAX_QUESTION_OPTIONS } from '../question-options.js';
import { CreateQuestionDto, QuestionOptionDto } from './create-question.dto.js';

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

export class MapTargetQueryDto {
  @Transform(trimmed)
  @IsMongoId()
  chapterId: string;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: MapTargetQueryDto) =>
      dto.topicId !== undefined && dto.topicId !== null,
  )
  @IsMongoId()
  topicId?: string | null;

  @Transform(trimmed)
  @IsIn(QUESTION_LANGUAGES)
  targetLanguage: QuestionLanguage;
}

export class TranslateQuestionDraftDto {
  @Transform(trimmed)
  @IsOptional()
  @IsIn(QUESTION_LANGUAGES)
  sourceLanguage?: QuestionLanguage;

  @Transform(trimmed)
  @IsIn(QUESTION_LANGUAGES)
  targetLanguage: QuestionLanguage;

  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  text: string;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: TranslateQuestionDraftDto) =>
      dto.chapterId !== undefined && dto.chapterId !== null,
  )
  @IsMongoId()
  chapterId?: string;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: TranslateQuestionDraftDto) =>
      dto.topicId !== undefined && dto.topicId !== null,
  )
  @IsMongoId()
  topicId?: string | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuestionOptionDto)
  @ArrayMaxSize(MAX_QUESTION_OPTIONS)
  options?: QuestionOptionDto[];

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(5000)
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

export class CreateBilingualQuestionDto {
  @ValidateNested()
  @Type(() => CreateQuestionDto)
  primary: CreateQuestionDto;

  @ValidateNested()
  @Type(() => CreateQuestionDto)
  secondary: CreateQuestionDto;

  @Transform(trimmed)
  @IsOptional()
  @IsIn(TRANSLATION_STATUSES)
  secondaryTranslationStatus?: TranslationStatus;
}

export class GenerateTranslationDto {
  @Transform(trimmed)
  @IsOptional()
  @IsIn(QUESTION_LANGUAGES)
  targetLanguage?: QuestionLanguage;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: GenerateTranslationDto) =>
      dto.targetChapterId !== undefined && dto.targetChapterId !== null,
  )
  @IsMongoId()
  targetChapterId?: string;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: GenerateTranslationDto) =>
      dto.targetTopicId !== undefined && dto.targetTopicId !== null,
  )
  @IsMongoId()
  targetTopicId?: string | null;

  @Transform(trimmed)
  @ValidateIf((dto: GenerateTranslationDto) => dto.text !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  text?: string;

  @ValidateIf((dto: GenerateTranslationDto) => dto.options !== undefined)
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuestionOptionDto)
  @ArrayMaxSize(MAX_QUESTION_OPTIONS)
  options?: QuestionOptionDto[];

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  answer?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  explanation?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsIn(QUESTION_STATUSES)
  status?: QuestionStatus;

  @Transform(trimmed)
  @IsOptional()
  @IsIn(TRANSLATION_STATUSES)
  translationStatus?: TranslationStatus;
}

export class BulkTranslateQuestionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(25)
  @IsMongoId({ each: true })
  questionIds: string[];

  @Transform(trimmed)
  @IsIn(QUESTION_LANGUAGES)
  targetLanguage: QuestionLanguage;

  @Transform(trimmed)
  @IsOptional()
  @IsIn(QUESTION_STATUSES)
  status?: QuestionStatus;
}
