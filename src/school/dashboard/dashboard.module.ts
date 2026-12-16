import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../../auth/auth.module.js';
import { Blueprint, BlueprintSchema } from '../../schemas/blueprint.schema.js';
import {
  GeneratedPaper,
  GeneratedPaperSchema,
} from '../../schemas/generated-paper.schema.js';
import { Question, QuestionSchema } from '../../schemas/question.schema.js';
import { Standard, StandardSchema } from '../../schemas/standard.schema.js';
import { Subject, SubjectSchema } from '../../schemas/subject.schema.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: GeneratedPaper.name, schema: GeneratedPaperSchema },
      { name: Question.name, schema: QuestionSchema },
      { name: Blueprint.name, schema: BlueprintSchema },
      { name: Standard.name, schema: StandardSchema },
      { name: Subject.name, schema: SubjectSchema },
    ]),
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
