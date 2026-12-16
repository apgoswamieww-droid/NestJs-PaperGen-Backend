import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdminAuthModule } from './admin/auth/admin-auth.module.js';
import { AdminPlansModule } from './admin/plans/admin-plans.module.js';
import { AdminSchoolsModule } from './admin/schools/admin-schools.module.js';
import { AdminTextbooksModule } from './admin/textbooks/admin-textbooks.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { PermissionsModule } from './auth/permissions.module.js';
import { BloomLevelsModule } from './school/bloom-levels/bloom-levels.module.js';
import {
  appConfig,
  authConfig,
  autoMcqConfig,
  databaseConfig,
  mailConfig,
  ragConfig,
  storageConfig,
  translationConfig,
} from './config/configuration.js';
import { validateEnv } from './config/env.validation.js';
import { HealthModule } from './health/health.module.js';
import { ChaptersModule } from './school/chapters/chapters.module.js';
import { DashboardModule } from './school/dashboard/dashboard.module.js';
import { AiQuestionsModule } from './school/ai-questions/ai-questions.module.js';
import { AutoMcqModule } from './school/auto-mcq/auto-mcq.module.js';
import { BlueprintsModule } from './school/blueprints/blueprints.module.js';
import { PapersModule } from './school/papers/papers.module.js';
import { ReportsModule } from './school/reports/reports.module.js';
import { LlmRouterModule } from './school/shared/llm-router.module.js';
import { StorageModule } from './storage/storage.module.js';
import { DifficultyLevelsModule } from './school/difficulty-levels/difficulty-levels.module.js';
import { ExamTypesModule } from './school/exam-types/exam-types.module.js';
import { MediumsModule } from './school/mediums/mediums.module.js';
import { QuestionTypesModule } from './school/question-types/question-types.module.js';
import { QuestionsModule } from './school/questions/questions.module.js';
import { RolesModule } from './school/roles/roles.module.js';
import { StandardsModule } from './school/standards/standards.module.js';
import { SubjectsModule } from './school/subjects/subjects.module.js';
import { SchoolTextbooksModule } from './school/textbooks/school-textbooks.module.js';
import { TopicsModule } from './school/topics/topics.module.js';
import { SchoolUsersModule } from './school/users/school-users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      load: [
        appConfig,
        databaseConfig,
        authConfig,
        mailConfig,
        translationConfig,
        storageConfig,
        ragConfig,
        autoMcqConfig,
      ],
      validate: validateEnv,
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        throttlers: [
          {
            ttl:
              configService.getOrThrow<number>('app.throttleTtlSeconds') * 1000,
            limit: configService.getOrThrow<number>('app.throttleLimit'),
          },
        ],
      }),
    }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        uri: configService.getOrThrow<string>('database.uri'),
        serverSelectionTimeoutMS: 5_000,
        autoIndex: configService.get<boolean>('app.isProduction')
          ? false
          : true,
      }),
    }),
    HealthModule,
    PermissionsModule,
    LlmRouterModule,
    StorageModule,
    AuthModule,
    AdminAuthModule,
    AdminSchoolsModule,
    AdminTextbooksModule,
    AdminPlansModule,
    SchoolUsersModule,
    RolesModule,
    MediumsModule,
    StandardsModule,
    SubjectsModule,
    ChaptersModule,
    TopicsModule,
    QuestionTypesModule,
    QuestionsModule,
    AiQuestionsModule,
    AutoMcqModule,
    SchoolTextbooksModule,
    DifficultyLevelsModule,
    BloomLevelsModule,
    ExamTypesModule,
    BlueprintsModule,
    PapersModule,
    ReportsModule,
    DashboardModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
