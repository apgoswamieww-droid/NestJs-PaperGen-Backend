import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsMongoId,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  CHAPTER_REFERENCE_TYPES,
  CHAPTER_STATUSES,
  type ChapterReferenceType,
  type ChapterStatus,
} from '../../../schemas/chapter.schema.js';
import { EQUIVALENCE_KEY_PATTERN } from '../../shared/bilingual.utils.js';

function trimmed({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function nullableLower({ value }: { value: unknown }): unknown {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  if (typeof value !== 'string') {
    return value;
  }

  const next = value.trim().toLowerCase();

  return next === '' ? null : next;
}

export class UpdateChapterDto {
  @Transform(trimmed)
  @ValidateIf((dto: UpdateChapterDto) => dto.name !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name?: string;

  @ValidateIf((dto: UpdateChapterDto) => dto.subjectId !== undefined)
  @IsMongoId()
  subjectId?: string;

  @Transform(trimmed)
  @ValidateIf((dto: UpdateChapterDto) => dto.referenceType !== undefined)
  @IsIn(CHAPTER_REFERENCE_TYPES)
  referenceType?: ChapterReferenceType;

  @ValidateIf((dto: UpdateChapterDto) => dto.order !== undefined)
  @IsInt()
  @Min(1)
  @Max(100)
  order?: number;

  @Transform(nullableLower)
  @ValidateIf(
    (dto: UpdateChapterDto) =>
      dto.equivalenceKey !== undefined && dto.equivalenceKey !== null,
  )
  @IsString()
  @MaxLength(80)
  @Matches(EQUIVALENCE_KEY_PATTERN)
  equivalenceKey?: string | null;

  @Transform(trimmed)
  @ValidateIf((dto: UpdateChapterDto) => dto.status !== undefined)
  @IsIn(CHAPTER_STATUSES)
  status?: ChapterStatus;
}
