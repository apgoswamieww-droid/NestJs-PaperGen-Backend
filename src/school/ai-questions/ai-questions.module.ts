import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../../auth/auth.module.js';
import {
  AiGenerationBatch,
  AiGenerationBatchSchema,
} from '../../schemas/ai-generation-batch.schema.js';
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
import { Topic, TopicSchema } from '../../schemas/topic.schema.js';
import { QuestionsModule } from '../questions/questions.module.js';
import { TextbooksCoreModule } from '../../textbooks/textbooks.module.js';
import { AiQuestionsController } from './ai-questions.controller.js';
import { AiQuestionsService } from './ai-questions.service.js';
import { QUESTION_GENERATOR_PROVIDER } from './ai-questions.types.js';
import { FreeLlmGeneratorProvider } from './generation/free-llm-generator.provider.js';

@Module({
  imports: [
    AuthModule,
    QuestionsModule,
    TextbooksCoreModule,
    MongooseModule.forFeature([
      { name: AiGenerationBatch.name, schema: AiGenerationBatchSchema },
      { name: Question.name, schema: QuestionSchema },
      { name: Chapter.name, schema: ChapterSchema },
      { name: Topic.name, schema: TopicSchema },
      { name: Subject.name, schema: SubjectSchema },
      { name: Standard.name, schema: StandardSchema },
      { name: Medium.name, schema: MediumSchema },
      { name: QuestionType.name, schema: QuestionTypeSchema },
      { name: DifficultyLevel.name, schema: DifficultyLevelSchema },
      { name: BloomLevel.name, schema: BloomLevelSchema },
    ]),
  ],
  controllers: [AiQuestionsController],
  providers: [
    AiQuestionsService,
    FreeLlmGeneratorProvider,
    {
      provide: QUESTION_GENERATOR_PROVIDER,
      useExisting: FreeLlmGeneratorProvider,
    },
  ],
  exports: [QUESTION_GENERATOR_PROVIDER],
})
export class AiQuestionsModule {}
