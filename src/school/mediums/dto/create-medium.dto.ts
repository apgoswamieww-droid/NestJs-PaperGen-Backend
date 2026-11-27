import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  MEDIUM_STATUSES,
  type MediumStatus,
} from '../../../schemas/medium.schema.js';
import { MEDIUM_CODE_PATTERN } from '../../shared/bilingual.utils.js';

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

export class CreateMediumDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name: string;

  @Transform(nullableLower)
  @ValidateIf(
    (dto: CreateMediumDto) => dto.code !== undefined && dto.code !== null,
  )
  @IsString()
  @MaxLength(16)
  @Matches(MEDIUM_CODE_PATTERN)
  code?: string | null;

  @Transform(trimmed)
  @IsOptional()
  @IsIn(MEDIUM_STATUSES)
  status?: MediumStatus;
}
