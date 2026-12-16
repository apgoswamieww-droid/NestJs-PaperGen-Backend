import { IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class ExportPaperPdfDto {
  @IsString()
  @MinLength(10)
  @MaxLength(2_500_000)
  html!: string;

  @ValidateIf((dto: ExportPaperPdfDto) => dto.fileName !== undefined)
  @IsString()
  @MaxLength(120)
  fileName?: string;
}
