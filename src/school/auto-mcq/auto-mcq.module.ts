import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../../auth/auth.module.js';
import {
  AutoMcqConfig,
  AutoMcqConfigSchema,
} from '../../schemas/auto-mcq-config.schema.js';
import {
  AutoMcqRunLog,
  AutoMcqRunLogSchema,
} from '../../schemas/auto-mcq-run-log.schema.js';
import {
  BloomLevel,
  BloomLevelSchema,
} from '../../schemas/bloom-level.schema.js';
import { Chapter, ChapterSchema } from '../../schemas/chapter.schema.js';
import {
  DifficultyLevel,
  DifficultyLevelSchema,
} from '../../schemas/difficulty-level.schema.js';
import { Medium, MediumSchema } from '../../schemas/medium.schema.js';
import {
  QuestionType,
  QuestionTypeSchema,
} from '../../schemas/question-type.schema.js';
import { Question, QuestionSchema } from '../../schemas/question.schema.js';
import { Standard, StandardSchema } from '../../schemas/standard.schema.js';
import { Subject, SubjectSchema } from '../../schemas/subject.schema.js';
import { Textbook, TextbookSchema } from '../../schemas/textbook.schema.js';
import { Topic, TopicSchema } from '../../schemas/topic.schema.js';
import { TextbooksCoreModule } from '../../textbooks/textbooks.module.js';
import { AiQuestionsModule } from '../ai-questions/ai-questions.module.js';
import { AutoMcqController } from './auto-mcq.controller.js';
import { AutoMcqSchedulerService } from './auto-mcq-scheduler.service.js';
import { AutoMcqService } from './auto-mcq.service.js';

@Module({
  imports: [
    AuthModule,
    TextbooksCoreModule,
    AiQuestionsModule,
    MongooseModule.forFeature([
      { name: AutoMcqConfig.name, schema: AutoMcqConfigSchema },
      { name: AutoMcqRunLog.name, schema: AutoMcqRunLogSchema },
      { name: Textbook.name, schema: TextbookSchema },
      { name: Medium.name, schema: MediumSchema },
      { name: Standard.name, schema: StandardSchema },
      { name: Subject.name, schema: SubjectSchema },
      { name: Chapter.name, schema: ChapterSchema },
      { name: Topic.name, schema: TopicSchema },
      { name: QuestionType.name, schema: QuestionTypeSchema },
      { name: DifficultyLevel.name, schema: DifficultyLevelSchema },
      { name: BloomLevel.name, schema: BloomLevelSchema },
      { name: Question.name, schema: QuestionSchema },
    ]),
  ],
  controllers: [AutoMcqController],
  providers: [AutoMcqService, AutoMcqSchedulerService],
  exports: [AutoMcqService],
})
export class AutoMcqModule {}
