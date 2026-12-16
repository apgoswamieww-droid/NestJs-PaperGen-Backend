import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  BLUEPRINT_EXAM_CATEGORIES,
  BLUEPRINT_EXAM_TRACKS,
  type BlueprintExamCategory,
  type BlueprintExamTrack,
} from '../../../schemas/blueprint.schema.js';
import {
  BILINGUAL_LAYOUTS,
  OPTION_LAYOUTS,
  PAPER_LAYOUTS,
  PAPER_STATUSES,
  type BilingualLayout,
  type OptionLayout,
  type PaperLayout,
  type PaperStatus,
} from '../../../schemas/generated-paper.schema.js';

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

export class PaperHeaderConfigDto {
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(160)
  schoolName?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  subtitle?: string;

  @IsOptional()
  @IsBoolean()
  showLogo?: boolean;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  watermarkText?: string;

  @IsOptional()
  @IsBoolean()
  showExamDate?: boolean;

  @IsOptional()
  @IsBoolean()
  showStudentMetaBox?: boolean;
}

export class GeneratePaperDto {
  @IsMongoId()
  blueprintId: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsDateString()
  examDate?: string | null;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  batchOrShift?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10)
  excludeRecentPapersCount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4)
  setCount?: number;

  @IsOptional()
  @IsBoolean()
  shuffleOptions?: boolean;

  @IsOptional()
  @IsIn(PAPER_LAYOUTS)
  paperLayout?: PaperLayout;

  @IsOptional()
  @IsIn(BILINGUAL_LAYOUTS)
  bilingualLayout?: BilingualLayout;

  @IsOptional()
  @ValidateNested()
  @Type(() => PaperHeaderConfigDto)
  headerConfig?: PaperHeaderConfigDto;
}

export class PaperOptionsCustomLayoutDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4)
  columns: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(48)
  columnGap: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(32)
  rowGap: number;
}

export class UpdateSlotOptionsLayoutDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  slotId: string;

  @IsIn(OPTION_LAYOUTS)
  optionsLayout: OptionLayout;

  @IsOptional()
  @ValidateNested()
  @Type(() => PaperOptionsCustomLayoutDto)
  optionsCustomLayout?: PaperOptionsCustomLayoutDto | null;
}

export class UpdatePaperDto {
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsDateString()
  examDate?: string | null;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  batchOrShift?: string;

  @IsOptional()
  @IsIn(PAPER_LAYOUTS)
  paperLayout?: PaperLayout;

  @IsOptional()
  @IsIn(BILINGUAL_LAYOUTS)
  bilingualLayout?: BilingualLayout;

  @IsOptional()
  @ValidateNested()
  @Type(() => PaperHeaderConfigDto)
  headerConfig?: PaperHeaderConfigDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(25)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  instructions?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  reorderSectionIndex?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(250)
  @IsString({ each: true })
  reorderSlotIds?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateSlotOptionsLayoutDto)
  slotOptionsLayout?: UpdateSlotOptionsLayoutDto;
}

export class SwapPaperSlotDto {
  @Transform(blankToUndefined)
  @IsOptional()
  @IsMongoId()
  replacementQuestionId?: string;

  @IsOptional()
  @IsBoolean()
  replaceOrAlternative?: boolean;
}

export class RegeneratePaperDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10)
  excludeRecentPapersCount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4)
  setCount?: number;

  @IsOptional()
  @IsBoolean()
  shuffleOptions?: boolean;
}

export class ListPapersQueryDto {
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
  blueprintId?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsMongoId()
  subjectId?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsIn(PAPER_STATUSES)
  status?: PaperStatus;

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
