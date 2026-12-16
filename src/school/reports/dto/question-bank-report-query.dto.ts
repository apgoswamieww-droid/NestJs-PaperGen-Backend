import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsMongoId, ValidateIf } from 'class-validator';
import {
  QUESTION_LANGUAGES,
  type QuestionLanguage,
} from '../../../schemas/question.schema.js';

export const REPORT_EXPORT_FORMATS = ['xlsx'] as const;
export type ReportExportFormat = (typeof REPORT_EXPORT_FORMATS)[number];

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function optionalMongoId(
  dto: QuestionBankReportQueryDto,
  field: 'mediumId' | 'standardId' | 'subjectId' | 'chapterId',
): boolean {
  const value = dto[field];
  return value !== undefined && value !== '';
}

export class QuestionBankReportQueryDto {
  @Transform(({ value }: { value: unknown }) => trimString(value))
  @ValidateIf((dto: QuestionBankReportQueryDto) =>
    optionalMongoId(dto, 'mediumId'),
  )
  @IsMongoId()
  mediumId?: string;

  @Transform(({ value }: { value: unknown }) => trimString(value))
  @ValidateIf((dto: QuestionBankReportQueryDto) =>
    optionalMongoId(dto, 'standardId'),
  )
  @IsMongoId()
  standardId?: string;

  @Transform(({ value }: { value: unknown }) => trimString(value))
  @ValidateIf((dto: QuestionBankReportQueryDto) =>
    optionalMongoId(dto, 'subjectId'),
  )
  @IsMongoId()
  subjectId?: string;

  @Transform(({ value }: { value: unknown }) => trimString(value))
  @ValidateIf((dto: QuestionBankReportQueryDto) =>
    optionalMongoId(dto, 'chapterId'),
  )
  @IsMongoId()
  chapterId?: string;

  @Transform(({ value }: { value: unknown }) => trimString(value))
  @ValidateIf(
    (dto: QuestionBankReportQueryDto) =>
      dto.language !== undefined && dto.language !== '',
  )
  @IsIn(QUESTION_LANGUAGES)
  language?: QuestionLanguage | '';

  @Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
    const raw = obj[key];
    if (raw === undefined || raw === '') {
      return true;
    }
    return raw === true || raw === 'true' || raw === '1';
  })
  @IsBoolean()
  includeEmpty: boolean = true;
}

export class ExportQuestionBankReportQueryDto extends QuestionBankReportQueryDto {
  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 'xlsx' : trimString(value),
  )
  @IsIn(REPORT_EXPORT_FORMATS)
  format: ReportExportFormat = 'xlsx';
}
