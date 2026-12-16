import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../../auth/auth.module.js';
import { Chapter, ChapterSchema } from '../../schemas/chapter.schema.js';
import { Medium, MediumSchema } from '../../schemas/medium.schema.js';
import { Question, QuestionSchema } from '../../schemas/question.schema.js';
import { Standard, StandardSchema } from '../../schemas/standard.schema.js';
import { Subject, SubjectSchema } from '../../schemas/subject.schema.js';
import { Tenant, TenantSchema } from '../../schemas/tenant.schema.js';
import { Topic, TopicSchema } from '../../schemas/topic.schema.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: Question.name, schema: QuestionSchema },
      { name: Medium.name, schema: MediumSchema },
      { name: Standard.name, schema: StandardSchema },
      { name: Subject.name, schema: SubjectSchema },
      { name: Chapter.name, schema: ChapterSchema },
      { name: Topic.name, schema: TopicSchema },
      { name: Tenant.name, schema: TenantSchema },
    ]),
  ],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
