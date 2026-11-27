import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { type Model } from 'mongoose';
import { AppModule } from '../app.module.js';
import { Chapter } from '../schemas/chapter.schema.js';
import { Medium } from '../schemas/medium.schema.js';
import { Question } from '../schemas/question.schema.js';
import { Standard } from '../schemas/standard.schema.js';
import { Subject } from '../schemas/subject.schema.js';
import { Topic } from '../schemas/topic.schema.js';
import {
  buildChapterEquivalenceKey,
  buildStandardEquivalenceKey,
  buildSubjectEquivalenceKey,
  buildTopicEquivalenceKey,
  inferLanguageFromMedium,
  inferMediumCode,
} from '../school/shared/bilingual.utils.js';

async function main(): Promise<void> {
  await ConfigModule.envVariablesLoaded;
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    void app.get(ConfigService);

    const mediumModel = app.get<Model<Medium>>(getModelToken(Medium.name));
    const standardModel = app.get<Model<Standard>>(
      getModelToken(Standard.name),
    );
    const subjectModel = app.get<Model<Subject>>(getModelToken(Subject.name));
    const chapterModel = app.get<Model<Chapter>>(getModelToken(Chapter.name));
    const topicModel = app.get<Model<Topic>>(getModelToken(Topic.name));
    const questionModel = app.get<Model<Question>>(
      getModelToken(Question.name),
    );

    const mediums = await mediumModel.find().exec();
    const mediumById = new Map<string, { name: string; code: string | null }>();

    for (const medium of mediums) {
      const code = inferMediumCode(medium.name, medium.code);

      mediumById.set(medium._id.toString(), { name: medium.name, code });

      if (code && !medium.code) {
        await mediumModel.updateOne({ _id: medium._id }, { $set: { code } });
      }
    }

    const standards = await standardModel.find().exec();
    const standardOrderById = new Map<string, number>();

    for (const standard of standards) {
      standardOrderById.set(standard._id.toString(), standard.order);

      if (!standard.equivalenceKey) {
        await standardModel.updateOne(
          { _id: standard._id },
          {
            $set: {
              equivalenceKey: buildStandardEquivalenceKey(standard.order),
            },
          },
        );
      }
    }

    const subjects = await subjectModel.find().exec();
    const subjectMetaById = new Map<
      string,
      { standardOrder: number; subjectOrder: number; mediumId?: string }
    >();
    const standardMediumById = new Map(
      standards.map((s) => [s._id.toString(), s.mediumId.toString()]),
    );

    for (const subject of subjects) {
      const standardOrder =
        standardOrderById.get(subject.standardId.toString()) ?? 1;

      subjectMetaById.set(subject._id.toString(), {
        standardOrder,
        subjectOrder: subject.order,
        mediumId: standardMediumById.get(subject.standardId.toString()),
      });

      if (!subject.equivalenceKey) {
        await subjectModel.updateOne(
          { _id: subject._id },
          {
            $set: {
              equivalenceKey: buildSubjectEquivalenceKey(
                standardOrder,
                subject.order,
              ),
            },
          },
        );
      }
    }

    const chapters = await chapterModel.find().exec();
    const chapterMetaById = new Map<
      string,
      {
        standardOrder: number;
        subjectOrder: number;
        chapterOrder: number;
        mediumId?: string;
      }
    >();

    for (const chapter of chapters) {
      const subjectMeta = subjectMetaById.get(chapter.subjectId.toString());
      const standardOrder = subjectMeta?.standardOrder ?? 1;
      const subjectOrder = subjectMeta?.subjectOrder ?? 1;

      chapterMetaById.set(chapter._id.toString(), {
        standardOrder,
        subjectOrder,
        chapterOrder: chapter.order,
        mediumId: subjectMeta?.mediumId,
      });

      if (!chapter.equivalenceKey) {
        await chapterModel.updateOne(
          { _id: chapter._id },
          {
            $set: {
              equivalenceKey: buildChapterEquivalenceKey(
                standardOrder,
                subjectOrder,
                chapter.order,
              ),
            },
          },
        );
      }
    }

    const topics = await topicModel.find().exec();

    for (const topic of topics) {
      if (!topic.equivalenceKey) {
        const chapterMeta = chapterMetaById.get(topic.chapterId.toString());

        await topicModel.updateOne(
          { _id: topic._id },
          {
            $set: {
              equivalenceKey: buildTopicEquivalenceKey(
                chapterMeta?.standardOrder ?? 1,
                chapterMeta?.subjectOrder ?? 1,
                chapterMeta?.chapterOrder ?? 1,
                topic.order,
              ),
            },
          },
        );
      }
    }

    const questions = await questionModel.find().exec();

    for (const question of questions) {
      const chapterMeta = chapterMetaById.get(question.chapterId.toString());
      const medium = chapterMeta?.mediumId
        ? mediumById.get(chapterMeta.mediumId)
        : undefined;
      const language = medium
        ? inferLanguageFromMedium(medium.name, medium.code)
        : 'en';

      await questionModel.updateOne(
        { _id: question._id },
        {
          $set: {
            language: question.language ?? language,
            translationStatus: question.translationStatus ?? 'original',
          },
        },
      );
    }

    process.stdout.write(
      `Backfill complete: ${mediums.length} mediums, ${standards.length} standards, ${subjects.length} subjects, ${chapters.length} chapters, ${topics.length} topics, ${questions.length} questions.\n`,
    );
  } finally {
    await app.close();
  }
}

void main();
