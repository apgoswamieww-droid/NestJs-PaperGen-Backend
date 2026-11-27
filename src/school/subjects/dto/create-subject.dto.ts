import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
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

export class CreateSubjectDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name: string;

  @IsMongoId()
  standardId: string;

  @IsInt()
  @Min(1)
  @Max(100)
  order: number;

  @Transform(nullableLower)
  @ValidateIf(
    (dto: CreateSubjectDto) =>
      dto.equivalenceKey !== undefined && dto.equivalenceKey !== null,
  )
  @IsString()
  @MaxLength(80)
  @Matches(EQUIVALENCE_KEY_PATTERN)
  equivalenceKey?: string | null;

  @Transform(trimmed)
  @IsOptional()
  @IsIn(SUBJECT_STATUSES)
  status?: SubjectStatus;
}
