import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsMongoId,
  IsNumber,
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
  BLUEPRINT_CHOICE_MODES,
  BLUEPRINT_EXAM_CATEGORIES,
  BLUEPRINT_EXAM_TRACKS,
  BLUEPRINT_LANGUAGE_MODES,
  BLUEPRINT_STATUSES,
  type BlueprintChoiceMode,
  type BlueprintExamCategory,
  type BlueprintExamTrack,
  type BlueprintLanguageMode,
  type BlueprintStatus,
} from '../../../schemas/blueprint.schema.js';

function trimmed({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function blankToUndefined({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }

  const clean = value.trim();

  return clean === '' ? undefined : clean;
}

export class BlueprintRuleDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  ruleId: string;

  @IsInt()
  @Min(1)
  @Max(200)
  order: number;

  @IsMongoId()
  questionTypeId: string;

  @IsInt()
  @Min(1)
  @Max(200)
  questionCount: number;

  @IsInt()
  @Min(1)
  @Max(200)
  attemptCount: number;

  @IsNumber()
  @Min(0.25)
  @Max(100)
  marksPerQuestion: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(25)
  negativeMarksPerQuestion?: number;

  @IsOptional()
  @IsBoolean()
  partialMarking?: boolean;

  @IsOptional()
  @IsBoolean()
  hasInternalOr?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsMongoId({ each: true })
  chapterIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsMongoId({ each: true })
  topicIds?: string[];

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: BlueprintRuleDto) =>
      dto.difficultyLevelId !== undefined && dto.difficultyLevelId !== null,
  )
  @IsMongoId()
  difficultyLevelId?: string | null;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: BlueprintRuleDto) =>
      dto.bloomLevelId !== undefined && dto.bloomLevelId !== null,
  )
  @IsMongoId()
  bloomLevelId?: string | null;

  @IsOptional()
  @IsBoolean()
  requireBilingualPair?: boolean;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class BlueprintSectionDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  sectionKey: string;

  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  instructions?: string;

  @IsInt()
  @Min(1)
  @Max(50)
  order: number;

  @Transform(blankToUndefined)
  @ValidateIf(
    (dto: BlueprintSectionDto) =>
      dto.subjectId !== undefined && dto.subjectId !== null,
  )
  @IsMongoId()
  subjectId?: string | null;

  @IsIn(BLUEPRINT_CHOICE_MODES)
  choiceMode: BlueprintChoiceMode;

  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => BlueprintRuleDto)
  rules: BlueprintRuleDto[];
}

export class BlueprintTargetSliceDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  label: string;

  @IsNumber()
  @Min(0)
  @Max(100)
  targetPercent: number;
}

export class BlueprintTargetsDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(15)
  @ValidateNested({ each: true })
  @Type(() => BlueprintTargetSliceDto)
  difficulty?: BlueprintTargetSliceDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(15)
  @ValidateNested({ each: true })
  @Type(() => BlueprintTargetSliceDto)
  bloom?: BlueprintTargetSliceDto[];
}

export class CreateBlueprintDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(40)
  code?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(600)
  description?: string;

  @IsOptional()
  @IsIn(BLUEPRINT_EXAM_CATEGORIES)
  examCategory?: BlueprintExamCategory;

  @IsOptional()
  @IsIn(BLUEPRINT_EXAM_TRACKS)
  examBoardOrTrack?: BlueprintExamTrack;

  @IsMongoId()
  examTypeId: string;

  @IsMongoId()
  mediumId: string;

  @IsMongoId()
  standardId: string;

  @IsMongoId()
  subjectId: string;

  @IsOptional()
  @IsBoolean()
  multiSubject?: boolean;

  @IsOptional()
  @IsIn(BLUEPRINT_LANGUAGE_MODES)
  languageMode?: BlueprintLanguageMode;

  @IsNumber()
  @Min(1)
  @Max(2000)
  totalMarks: number;

  @IsOptional()
  @ValidateIf(
    (dto: CreateBlueprintDto) =>
      dto.passingMarks !== undefined && dto.passingMarks !== null,
  )
  @IsNumber()
  @Min(1)
  @Max(2000)
  passingMarks?: number | null;

  @IsInt()
  @Min(5)
  @Max(600)
  durationMinutes: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  instructions?: string[];

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => BlueprintSectionDto)
  sections: BlueprintSectionDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => BlueprintTargetsDto)
  targets?: BlueprintTargetsDto;

  @IsOptional()
  @IsIn(BLUEPRINT_STATUSES)
  status?: BlueprintStatus;
}

export class UpdateBlueprintDto {
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(40)
  code?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(600)
  description?: string;

  @IsOptional()
  @IsIn(BLUEPRINT_EXAM_CATEGORIES)
  examCategory?: BlueprintExamCategory;

  @IsOptional()
  @IsIn(BLUEPRINT_EXAM_TRACKS)
  examBoardOrTrack?: BlueprintExamTrack;

  @IsOptional()
  @IsMongoId()
  examTypeId?: string;

  @IsOptional()
  @IsMongoId()
  mediumId?: string;

  @IsOptional()
  @IsMongoId()
  standardId?: string;

  @IsOptional()
  @IsMongoId()
  subjectId?: string;

  @IsOptional()
  @IsBoolean()
  multiSubject?: boolean;

  @IsOptional()
  @IsIn(BLUEPRINT_LANGUAGE_MODES)
  languageMode?: BlueprintLanguageMode;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(2000)
  totalMarks?: number;

  @IsOptional()
  @ValidateIf(
    (dto: UpdateBlueprintDto) =>
      dto.passingMarks !== undefined && dto.passingMarks !== null,
  )
  @IsNumber()
  @Min(1)
  @Max(2000)
  passingMarks?: number | null;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(600)
  durationMinutes?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  instructions?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => BlueprintSectionDto)
  sections?: BlueprintSectionDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => BlueprintTargetsDto)
  targets?: BlueprintTargetsDto;

  @IsOptional()
  @IsIn(BLUEPRINT_STATUSES)
  status?: BlueprintStatus;
}

export class UpdateBlueprintStatusDto {
  @IsIn(BLUEPRINT_STATUSES)
  status: BlueprintStatus;
}

export class CloneBlueprintDto {
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsMongoId()
  targetMediumId?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsMongoId()
  examTypeId?: string;
}

export class CheckBlueprintAvailabilityDto {
  @IsMongoId()
  mediumId: string;

  @IsMongoId()
  standardId: string;

  @IsMongoId()
  subjectId: string;

  @IsOptional()
  @IsIn(BLUEPRINT_LANGUAGE_MODES)
  languageMode?: BlueprintLanguageMode;

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => BlueprintSectionDto)
  sections: BlueprintSectionDto[];
}

export class ListBlueprintsQueryDto {
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsIn(BLUEPRINT_EXAM_CATEGORIES)
  examCategory?: BlueprintExamCategory;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsIn(BLUEPRINT_EXAM_TRACKS)
  examBoardOrTrack?: BlueprintExamTrack;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsMongoId()
  examTypeId?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsMongoId()
  mediumId?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsMongoId()
  standardId?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsMongoId()
  subjectId?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsIn(BLUEPRINT_LANGUAGE_MODES)
  languageMode?: BlueprintLanguageMode;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsIn(BLUEPRINT_STATUSES)
  status?: BlueprintStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize?: number;
}
