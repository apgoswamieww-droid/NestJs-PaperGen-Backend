import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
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
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  S3_PROVIDER_PRESETS,
  TENANT_STORAGE_MODES,
  type S3ProviderPreset,
  type TenantStorageMode,
} from '../../schemas/tenant.schema.js';
import {
  TEXTBOOK_BOARDS,
  TEXTBOOK_LANGUAGES,
  TEXTBOOK_MATERIAL_TYPES,
  TEXTBOOK_SCOPES,
  type TextbookBoard,
  type TextbookLanguage,
  type TextbookMaterialType,
  type TextbookScope,
} from '../../schemas/textbook.schema.js';

function trimmed({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function optionalNonEmpty(dto: object, field: string): boolean {
  const value = (dto as Record<string, unknown>)[field];

  return value !== undefined && value !== '' && value !== null;
}

export class UploadTextbookDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  title: string;

  @IsIn(TEXTBOOK_BOARDS)
  board: TextbookBoard = 'ncert';

  @IsIn(TEXTBOOK_LANGUAGES)
  language: TextbookLanguage = 'en';

  @IsOptional()
  @IsIn(TEXTBOOK_MATERIAL_TYPES)
  materialType?: TextbookMaterialType = 'textbook';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  standardOrder: number;

  @Transform(trimmed)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  subjectName: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(20)
  editionYear?: string;
}

export class ListTextbooksQueryDto {
  @Transform(trimmed)
  @ValidateIf((dto: ListTextbooksQueryDto) => optionalNonEmpty(dto, 'search'))
  @IsString()
  @MaxLength(100)
  search?: string;

  @Transform(trimmed)
  @ValidateIf((dto: ListTextbooksQueryDto) => optionalNonEmpty(dto, 'scope'))
  @IsIn(TEXTBOOK_SCOPES)
  scope?: TextbookScope | '';

  @Transform(trimmed)
  @ValidateIf((dto: ListTextbooksQueryDto) => optionalNonEmpty(dto, 'tenantId'))
  @IsMongoId()
  tenantId?: string;

  @Transform(trimmed)
  @ValidateIf((dto: ListTextbooksQueryDto) => optionalNonEmpty(dto, 'board'))
  @IsIn(TEXTBOOK_BOARDS)
  board?: TextbookBoard | '';

  @Transform(trimmed)
  @ValidateIf((dto: ListTextbooksQueryDto) => optionalNonEmpty(dto, 'language'))
  @IsIn(TEXTBOOK_LANGUAGES)
  language?: TextbookLanguage | '';

  @ValidateIf((dto: ListTextbooksQueryDto) =>
    optionalNonEmpty(dto, 'standardOrder'),
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  standardOrder?: number;

  @IsOptional()
  @Transform(
    ({ value }: { value: unknown }) =>
      value === true || value === 'true' || value === '1',
  )
  @IsBoolean()
  readyOnly?: boolean = false;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @Type(() => Number)
  @IsIn([10, 20, 50])
  pageSize: number = 20;
}

export class ChapterRangeItemDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  chapterOrder: number;

  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  equivalenceKey?: string | null;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  startPage: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  endPage: number;
}

export class UpdateChaptersMapDto {
  @IsArray()
  @ArrayMaxSize(80)
  @ValidateNested({ each: true })
  @Type(() => ChapterRangeItemDto)
  chaptersMap: ChapterRangeItemDto[];
}

export class UpdateTenantStorageDto {
  @IsIn(TENANT_STORAGE_MODES)
  provider: TenantStorageMode;

  @IsOptional()
  @IsIn(S3_PROVIDER_PRESETS)
  s3ProviderLabel?: S3ProviderPreset;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  endpoint?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  region?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  bucket?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  accessKeyId?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(400)
  secretAccessKey?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  prefix?: string;

  @IsOptional()
  @IsBoolean()
  forcePathStyle?: boolean;
}

export class TestTenantStorageDto {
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  endpoint?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  region?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  bucket?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  accessKeyId?: string;

  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(400)
  secretAccessKey?: string;

  @IsOptional()
  @IsBoolean()
  forcePathStyle?: boolean;
}
