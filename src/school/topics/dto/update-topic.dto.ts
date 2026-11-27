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
  TOPIC_STATUSES,
  type TopicStatus,
} from '../../../schemas/topic.schema.js';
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

export class UpdateTopicDto {
  @Transform(trimmed)
  @ValidateIf((dto: UpdateTopicDto) => dto.name !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name?: string;

  @ValidateIf((dto: UpdateTopicDto) => dto.chapterId !== undefined)
  @IsMongoId()
  chapterId?: string;

  @ValidateIf((dto: UpdateTopicDto) => dto.order !== undefined)
  @IsInt()
  @Min(1)
  @Max(100)
  order?: number;

  @Transform(nullableLower)
  @ValidateIf(
    (dto: UpdateTopicDto) =>
      dto.equivalenceKey !== undefined && dto.equivalenceKey !== null,
  )
  @IsString()
  @MaxLength(80)
  @Matches(EQUIVALENCE_KEY_PATTERN)
  equivalenceKey?: string | null;

  @Transform(trimmed)
  @ValidateIf((dto: UpdateTopicDto) => dto.status !== undefined)
  @IsIn(TOPIC_STATUSES)
  status?: TopicStatus;
}
