import { ArrayMaxSize, IsArray, IsMongoId, ValidateIf } from 'class-validator';

export class UpdateStudentSubjectsDto {
  @IsArray()
  @ArrayMaxSize(50)
  @IsMongoId({ each: true, message: 'subjectIds contains an invalid subject.' })
  subjectIds!: string[];

  @ValidateIf(
    (dto: UpdateStudentSubjectsDto) =>
      dto.mediumId !== undefined && dto.mediumId !== '',
  )
  @IsMongoId({ message: 'mediumId must be a valid medium.' })
  mediumId?: string;

  @ValidateIf(
    (dto: UpdateStudentSubjectsDto) =>
      dto.standardId !== undefined && dto.standardId !== '',
  )
  @IsMongoId({ message: 'standardId must be a valid standard.' })
  standardId?: string;
}
