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
  SUBJECT_STATUSES,
  type SubjectStatus,
} from '../../../schemas/subject.schema.js';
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

export class UpdateSubjectDto {
  @Transform(trimmed)
  @ValidateIf((dto: UpdateSubjectDto) => dto.name !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name?: string;

  @ValidateIf((dto: UpdateSubjectDto) => dto.standardId !== undefined)
  @IsMongoId()
  standardId?: string;

  @ValidateIf((dto: UpdateSubjectDto) => dto.order !== undefined)
  @IsInt()
  @Min(1)
  @Max(100)
  order?: number;

  @Transform(nullableLower)
  @ValidateIf(
    (dto: UpdateSubjectDto) =>
      dto.equivalenceKey !== undefined && dto.equivalenceKey !== null,
  )
  @IsString()
  @MaxLength(80)
  @Matches(EQUIVALENCE_KEY_PATTERN)
  equivalenceKey?: string | null;

  @Transform(trimmed)
  @ValidateIf((dto: UpdateSubjectDto) => dto.status !== undefined)
  @IsIn(SUBJECT_STATUSES)
  status?: SubjectStatus;
}
