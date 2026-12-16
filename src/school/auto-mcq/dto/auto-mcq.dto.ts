import { Transform, Type } from 'class-transformer';
import {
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
  ValidateNested,
} from 'class-validator';
import {
  QUESTION_STATUSES,
  type QuestionStatus,
} from '../../../schemas/question.schema.js';

export class TaxonomyWeightDto {
  @IsMongoId()
  id: string;

  @IsInt()
  @Min(0)
  @Max(100)
  weight: number;
}

export class UpdateAutoMcqConfigDto {
  @IsBoolean()
  enabled: boolean;

  @IsInt()
  @Min(1)
  @Max(25)
  questionsPerRun: number;

  @IsInt()
  @Min(15)
  @Max(1440)
  intervalMinutes: number;

  @IsInt()
  @Min(1)
  @Max(500)
  dailyCap: number;

  @IsIn(QUESTION_STATUSES)
  defaultStatus: QuestionStatus;

  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  mediumIds?: string[];

  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  standardIds?: string[];

  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  subjectIds?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TaxonomyWeightDto)
  difficultyWeights?: TaxonomyWeightDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TaxonomyWeightDto)
  bloomWeights?: TaxonomyWeightDto[];

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(500)
  customInstructions?: string;
}

export class RunNowAutoMcqDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(25)
  count?: number;
}

export class ListAutoMcqRunsQueryDto {
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsIn([10, 20, 50])
  pageSize: number = 10;
}
