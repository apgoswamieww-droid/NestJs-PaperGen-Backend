import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import { Chapter } from '../../../schemas/chapter.schema.js';
import { Medium } from '../../../schemas/medium.schema.js';
import type { QuestionLanguage } from '../../../schemas/question.schema.js';
import { Standard } from '../../../schemas/standard.schema.js';
import { Subject } from '../../../schemas/subject.schema.js';
import { Topic } from '../../../schemas/topic.schema.js';
import { inferMediumCode } from '../../shared/bilingual.utils.js';
import type { CrossMediumTargetMapping } from '../questions.types.js';

@Injectable()
export class CrossMediumMapperService {
  constructor(
    @InjectModel(Medium.name) private readonly mediumModel: Model<Medium>,
    @InjectModel(Standard.name)
    private readonly standardModel: Model<Standard>,
    @InjectModel(Subject.name) private readonly subjectModel: Model<Subject>,
    @InjectModel(Chapter.name) private readonly chapterModel: Model<Chapter>,
    @InjectModel(Topic.name) private readonly topicModel: Model<Topic>,
  ) {}

  async mapChapterAndTopic(
    tenantId: Types.ObjectId,
    targetLanguage: QuestionLanguage,
    sourceChapterId?: string | null,
    sourceTopicId?: string | null,
  ): Promise<CrossMediumTargetMapping> {
    const empty: CrossMediumTargetMapping = {
      targetLanguage,
      mediumId: null,
      mediumName: null,
      standardId: null,
      standardName: null,
      subjectId: null,
      subjectName: null,
      chapterId: null,
      chapterName: null,
      topicId: null,
      topicName: null,
      matchedBy: 'none',
    };

    const mediums = await this.mediumModel
      .find({ tenantId, deletedAt: null, status: 'active' })
      .exec();

    const targetMedium = mediums.find(
      (medium) => inferMediumCode(medium.name, medium.code) === targetLanguage,
    );

    if (!targetMedium) {
      return empty;
    }

    const base: CrossMediumTargetMapping = {
      ...empty,
      mediumId: targetMedium._id.toString(),
      mediumName: targetMedium.name,
    };

    if (!sourceChapterId || !Types.ObjectId.isValid(sourceChapterId)) {
      return base;
    }

    const sourceChapter = await this.chapterModel
      .findOne({ _id: sourceChapterId, tenantId, deletedAt: null })
      .exec();

    if (!sourceChapter) {
      return base;
    }

    const sourceSubject = await this.subjectModel
      .findOne({ _id: sourceChapter.subjectId, tenantId, deletedAt: null })
      .exec();
    const sourceStandard = sourceSubject
      ? await this.standardModel
          .findOne({ _id: sourceSubject.standardId, tenantId, deletedAt: null })
          .exec()
      : null;

    if (!sourceSubject || !sourceStandard) {
      return base;
    }

    const targetStandards = await this.standardModel
      .find({
        tenantId,
        mediumId: targetMedium._id,
        deletedAt: null,
        status: 'active',
      })
      .exec();

    const targetSubjects =
      targetStandards.length > 0
        ? await this.subjectModel
            .find({
              tenantId,
              standardId: { $in: targetStandards.map((s) => s._id) },
              deletedAt: null,
              status: 'active',
            })
            .exec()
        : [];

    const targetChapters =
      targetSubjects.length > 0
        ? await this.chapterModel
            .find({
              tenantId,
              subjectId: { $in: targetSubjects.map((s) => s._id) },
              deletedAt: null,
              status: 'active',
            })
            .exec()
        : [];

    let matchedChapter: (typeof targetChapters)[number] | undefined;
    let matchedBy: CrossMediumTargetMapping['matchedBy'] = 'none';

    if (sourceChapter.equivalenceKey) {
      matchedChapter = targetChapters.find(
        (candidate) =>
          candidate.equivalenceKey === sourceChapter.equivalenceKey,
      );

      if (matchedChapter) {
        matchedBy = 'equivalenceKey';
      }
    }

    if (!matchedChapter) {
      const matchedStandard =
        (sourceStandard.equivalenceKey
          ? targetStandards.find(
              (s) => s.equivalenceKey === sourceStandard.equivalenceKey,
            )
          : undefined) ??
        targetStandards.find(
          (s) =>
            s.nameKey === sourceStandard.nameKey ||
            s.order === sourceStandard.order,
        );

      const subjectsInStandard = matchedStandard
        ? targetSubjects.filter((s) => s.standardId.equals(matchedStandard._id))
        : [];

      const matchedSubject =
        (sourceSubject.equivalenceKey
          ? targetSubjects.find(
              (s) => s.equivalenceKey === sourceSubject.equivalenceKey,
            )
          : undefined) ??
        subjectsInStandard.find((s) => s.order === sourceSubject.order);

      if (matchedSubject) {
        matchedChapter = targetChapters.find(
          (c) =>
            c.subjectId.equals(matchedSubject._id) &&
            c.order === sourceChapter.order,
        );

        if (matchedChapter) {
          matchedBy = 'order';
        }
      }
    }

    if (!matchedChapter) {
      return base;
    }

    const matchedSubject = targetSubjects.find((s) =>
      s._id.equals(matchedChapter.subjectId),
    );
    const matchedStandard = matchedSubject
      ? targetStandards.find((s) => s._id.equals(matchedSubject.standardId))
      : undefined;

    let matchedTopicId: string | null = null;
    let matchedTopicName: string | null = null;

    if (sourceTopicId && Types.ObjectId.isValid(sourceTopicId)) {
      const sourceTopic = await this.topicModel
        .findOne({ _id: sourceTopicId, tenantId, deletedAt: null })
        .exec();

      if (sourceTopic) {
        const candidateTopics = await this.topicModel
          .find({
            tenantId,
            chapterId: matchedChapter._id,
            deletedAt: null,
            status: 'active',
          })
          .exec();

        const matchedTopic =
          (sourceTopic.equivalenceKey
            ? candidateTopics.find(
                (t) => t.equivalenceKey === sourceTopic.equivalenceKey,
              )
            : undefined) ??
          candidateTopics.find((t) => t.order === sourceTopic.order);

        if (matchedTopic) {
          matchedTopicId = matchedTopic._id.toString();
          matchedTopicName = matchedTopic.name;
        }
      }
    }

    return {
      targetLanguage,
      mediumId: targetMedium._id.toString(),
      mediumName: targetMedium.name,
      standardId: matchedStandard?._id.toString() ?? null,
      standardName: matchedStandard?.name ?? null,
      subjectId: matchedSubject?._id.toString() ?? null,
      subjectName: matchedSubject?.name ?? null,
      chapterId: matchedChapter._id.toString(),
      chapterName: matchedChapter.name,
      topicId: matchedTopicId,
      topicName: matchedTopicName,
      matchedBy,
    };
  }
}
