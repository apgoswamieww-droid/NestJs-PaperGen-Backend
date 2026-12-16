import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../../auth/auth.module.js';
import { Blueprint, BlueprintSchema } from '../../schemas/blueprint.schema.js';
import {
  BloomLevel,
  BloomLevelSchema,
} from '../../schemas/bloom-level.schema.js';
import { Chapter, ChapterSchema } from '../../schemas/chapter.schema.js';
import {
  DifficultyLevel,
  DifficultyLevelSchema,
} from '../../schemas/difficulty-level.schema.js';
import { ExamType, ExamTypeSchema } from '../../schemas/exam-type.schema.js';
import {
  GeneratedPaper,
  GeneratedPaperSchema,
} from '../../schemas/generated-paper.schema.js';
import { Medium, MediumSchema } from '../../schemas/medium.schema.js';
import {
  QuestionType,
  QuestionTypeSchema,
} from '../../schemas/question-type.schema.js';
import { Question, QuestionSchema } from '../../schemas/question.schema.js';
import { Standard, StandardSchema } from '../../schemas/standard.schema.js';
import { Subject, SubjectSchema } from '../../schemas/subject.schema.js';
import { Tenant, TenantSchema } from '../../schemas/tenant.schema.js';
import { User, UserSchema } from '../../schemas/user.schema.js';
import { PaperPdfService } from './paper-pdf.service.js';
import { PapersController } from './papers.controller.js';
import { PapersService } from './papers.service.js';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: GeneratedPaper.name, schema: GeneratedPaperSchema },
      { name: Blueprint.name, schema: BlueprintSchema },
      { name: Question.name, schema: QuestionSchema },
      { name: Tenant.name, schema: TenantSchema },
      { name: ExamType.name, schema: ExamTypeSchema },
      { name: Medium.name, schema: MediumSchema },
      { name: Standard.name, schema: StandardSchema },
      { name: Subject.name, schema: SubjectSchema },
      { name: Chapter.name, schema: ChapterSchema },
      { name: QuestionType.name, schema: QuestionTypeSchema },
      { name: DifficultyLevel.name, schema: DifficultyLevelSchema },
      { name: BloomLevel.name, schema: BloomLevelSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [PapersController],
  providers: [PapersService, PaperPdfService],
  exports: [PapersService],
})
export class PapersModule {}
