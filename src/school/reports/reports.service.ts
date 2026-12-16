import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model, type QueryFilter } from 'mongoose';
import type { AuthIdentity } from '../../auth/auth.types.js';
import {
  Chapter,
  type ChapterReferenceType,
} from '../../schemas/chapter.schema.js';
import { Medium } from '../../schemas/medium.schema.js';
import {
  Question,
  type QuestionGenerationSource,
  type QuestionLanguage,
  type QuestionStatus,
} from '../../schemas/question.schema.js';
import { Standard } from '../../schemas/standard.schema.js';
import { Subject } from '../../schemas/subject.schema.js';
import { Tenant } from '../../schemas/tenant.schema.js';
import { Topic } from '../../schemas/topic.schema.js';
import type { QuestionBankReportQueryDto } from './dto/question-bank-report-query.dto.js';
import type {
  ChapterQuestionStat,
  MediumQuestionStat,
  QuestionBankReportResponse,
  QuestionBankSummary,
  StandardQuestionStat,
  SubjectQuestionStat,
  TopicQuestionStat,
} from './reports.types.js';

interface AggregateRow {
  _id: {
    chapterId: Types.ObjectId;
    topicId: Types.ObjectId | null;
    status: QuestionStatus;
    language: QuestionLanguage;
    generationSource: QuestionGenerationSource;
  };
  count: number;
}

interface CountBucket {
  total: number;
  active: number;
  inactive: number;
  englishCount: number;
  gujaratiCount: number;
  manualCount: number;
  aiGeneratedCount: number;
}

interface LeanMedium {
  _id: Types.ObjectId;
  name: string;
}

interface LeanStandard {
  _id: Types.ObjectId;
  name: string;
  mediumId: Types.ObjectId;
  order: number;
}

interface LeanSubject {
  _id: Types.ObjectId;
  name: string;
  standardId: Types.ObjectId;
  order: number;
}

interface LeanChapter {
  _id: Types.ObjectId;
  name: string;
  subjectId: Types.ObjectId;
  referenceType: ChapterReferenceType;
  order: number;
}

interface LeanTopic {
  _id: Types.ObjectId;
  name: string;
  chapterId: Types.ObjectId;
  order: number;
}

function emptyBucket(): CountBucket {
  return {
    total: 0,
    active: 0,
    inactive: 0,
    englishCount: 0,
    gujaratiCount: 0,
    manualCount: 0,
    aiGeneratedCount: 0,
  };
}

function addToBucket(
  bucket: CountBucket,
  row: AggregateRow['_id'],
  count: number,
): void {
  bucket.total += count;
  if (row.status === 'active') {
    bucket.active += count;
  } else {
    bucket.inactive += count;
  }

  if (row.language === 'gu') {
    bucket.gujaratiCount += count;
  } else {
    bucket.englishCount += count;
  }

  if (row.generationSource === 'ai_generated') {
    bucket.aiGeneratedCount += count;
  } else {
    bucket.manualCount += count;
  }
}

function incrementMapBucket(
  map: Map<string, CountBucket>,
  key: string,
  row: AggregateRow['_id'],
  count: number,
): void {
  const existing = map.get(key) ?? emptyBucket();
  addToBucket(existing, row, count);
  map.set(key, existing);
}

function percentShare(part: number, total: number): number {
  if (total <= 0 || part <= 0) {
    return 0;
  }
  return Math.round((part / total) * 1000) / 10;
}

@Injectable()
export class ReportsService {
  constructor(
    @InjectModel(Question.name)
    private readonly questionModel: Model<Question>,
    @InjectModel(Medium.name)
    private readonly mediumModel: Model<Medium>,
    @InjectModel(Standard.name)
    private readonly standardModel: Model<Standard>,
    @InjectModel(Subject.name)
    private readonly subjectModel: Model<Subject>,
    @InjectModel(Chapter.name)
    private readonly chapterModel: Model<Chapter>,
    @InjectModel(Topic.name)
    private readonly topicModel: Model<Topic>,
    @InjectModel(Tenant.name)
    private readonly tenantModel: Model<Tenant>,
  ) {}

  async getQuestionBankReport(
    auth: AuthIdentity,
    query: QuestionBankReportQueryDto,
  ): Promise<QuestionBankReportResponse> {
    const tenantId = this.tenantScope(auth);
    const includeEmpty = query.includeEmpty !== false;
    const language = query.language || null;

    const [tenant, mediums, standards, subjects, chapters, topics] =
      await Promise.all([
        this.tenantModel
          .findById(tenantId)
          .select('name city')
          .lean<{ name?: string; city?: string }>()
          .exec(),
        this.mediumModel
          .find({ tenantId, deletedAt: null })
          .select('name')
          .sort({ name: 1, _id: 1 })
          .lean<LeanMedium[]>()
          .exec(),
        this.standardModel
          .find({ tenantId, deletedAt: null })
          .select('name mediumId order')
          .sort({ order: 1, name: 1, _id: 1 })
          .lean<LeanStandard[]>()
          .exec(),
        this.subjectModel
          .find({ tenantId, deletedAt: null })
          .select('name standardId order')
          .sort({ order: 1, name: 1, _id: 1 })
          .lean<LeanSubject[]>()
          .exec(),
        this.chapterModel
          .find({ tenantId, deletedAt: null })
          .select('name subjectId referenceType order')
          .sort({ order: 1, name: 1, _id: 1 })
          .lean<LeanChapter[]>()
          .exec(),
        this.topicModel
          .find({ tenantId, deletedAt: null })
          .select('name chapterId order')
          .sort({ order: 1, name: 1, _id: 1 })
          .lean<LeanTopic[]>()
          .exec(),
      ]);

    const mediumMap = new Map(mediums.map((m) => [m._id.toString(), m]));
    const standardMap = new Map(standards.map((s) => [s._id.toString(), s]));
    const subjectMap = new Map(subjects.map((s) => [s._id.toString(), s]));
    const chapterMap = new Map(chapters.map((c) => [c._id.toString(), c]));
    const topicMap = new Map(topics.map((t) => [t._id.toString(), t]));

    const filteredMediums = mediums.filter(
      (m) => !query.mediumId || m._id.toString() === query.mediumId,
    );
    const allowedMediumIds = new Set(
      filteredMediums.map((m) => m._id.toString()),
    );

    const filteredStandards = standards.filter(
      (s) =>
        allowedMediumIds.has(s.mediumId.toString()) &&
        (!query.standardId || s._id.toString() === query.standardId),
    );
    const allowedStandardIds = new Set(
      filteredStandards.map((s) => s._id.toString()),
    );

    const filteredSubjects = subjects.filter(
      (sub) =>
        allowedStandardIds.has(sub.standardId.toString()) &&
        (!query.subjectId || sub._id.toString() === query.subjectId),
    );
    const allowedSubjectIds = new Set(
      filteredSubjects.map((s) => s._id.toString()),
    );

    const filteredChapters = chapters.filter(
      (ch) =>
        allowedSubjectIds.has(ch.subjectId.toString()) &&
        (!query.chapterId || ch._id.toString() === query.chapterId),
    );
    const allowedChapterIds = filteredChapters.map((c) => c._id);
    const allowedChapterIdStrings = new Set(
      allowedChapterIds.map((id) => id.toString()),
    );

    const filteredTopics = topics.filter((t) =>
      allowedChapterIdStrings.has(t.chapterId.toString()),
    );

    let aggregateRows: AggregateRow[] = [];
    let deletedCount = 0;

    if (allowedChapterIds.length > 0) {
      const baseMatch: QueryFilter<Question> = {
        tenantId,
        chapterId: { $in: allowedChapterIds },
      };

      if (language) {
        baseMatch.language = language;
      }

      const [grouped, deleted] = await Promise.all([
        this.questionModel
          .aggregate<AggregateRow>([
            { $match: { ...baseMatch, deletedAt: null } },
            {
              $group: {
                _id: {
                  chapterId: '$chapterId',
                  topicId: '$topicId',
                  status: '$status',
                  language: '$language',
                  generationSource: '$generationSource',
                },
                count: { $sum: 1 },
              },
            },
          ])
          .exec(),
        this.questionModel
          .countDocuments({ ...baseMatch, deletedAt: { $ne: null } })
          .exec(),
      ]);

      aggregateRows = grouped;
      deletedCount = deleted;
    }

    const totalBucket = emptyBucket();
    const mediumBuckets = new Map<string, CountBucket>();
    const standardBuckets = new Map<string, CountBucket>();
    const subjectBuckets = new Map<string, CountBucket>();
    const chapterBuckets = new Map<string, CountBucket>();
    const topicBuckets = new Map<string, CountBucket>();
    const unassignedTopicBuckets = new Map<string, CountBucket>();

    for (const entry of aggregateRows) {
      const chId = entry._id.chapterId.toString();
      const chapter = chapterMap.get(chId);
      const subject = chapter
        ? subjectMap.get(chapter.subjectId.toString())
        : undefined;
      const standard = subject
        ? standardMap.get(subject.standardId.toString())
        : undefined;
      const medium = standard
        ? mediumMap.get(standard.mediumId.toString())
        : undefined;

      if (!chapter || !subject || !standard || !medium) {
        continue;
      }

      addToBucket(totalBucket, entry._id, entry.count);
      incrementMapBucket(
        mediumBuckets,
        medium._id.toString(),
        entry._id,
        entry.count,
      );
      incrementMapBucket(
        standardBuckets,
        standard._id.toString(),
        entry._id,
        entry.count,
      );
      incrementMapBucket(
        subjectBuckets,
        subject._id.toString(),
        entry._id,
        entry.count,
      );
      incrementMapBucket(chapterBuckets, chId, entry._id, entry.count);

      const topicId = entry._id.topicId?.toString() ?? null;
      if (topicId !== null && topicMap.has(topicId)) {
        incrementMapBucket(topicBuckets, topicId, entry._id, entry.count);
      } else {
        incrementMapBucket(
          unassignedTopicBuckets,
          chId,
          entry._id,
          entry.count,
        );
      }
    }

    const chapterCountBySubject = new Map<string, number>();
    const emptyChapterCountBySubject = new Map<string, number>();
    let emptyChapterCount = 0;

    for (const chapter of filteredChapters) {
      const subId = chapter.subjectId.toString();
      chapterCountBySubject.set(
        subId,
        (chapterCountBySubject.get(subId) ?? 0) + 1,
      );
      const bucket = chapterBuckets.get(chapter._id.toString());
      if (!bucket || bucket.total === 0) {
        emptyChapterCount++;
        emptyChapterCountBySubject.set(
          subId,
          (emptyChapterCountBySubject.get(subId) ?? 0) + 1,
        );
      }
    }

    const byMedium: MediumQuestionStat[] = filteredMediums
      .map((medium) => {
        const b = mediumBuckets.get(medium._id.toString()) ?? emptyBucket();
        return {
          mediumId: medium._id.toString(),
          mediumName: medium.name,
          total: b.total,
          active: b.active,
          inactive: b.inactive,
          englishCount: b.englishCount,
          gujaratiCount: b.gujaratiCount,
          sharePct: percentShare(b.total, totalBucket.total),
        };
      })
      .filter((row) => includeEmpty || row.total > 0);

    const byStandard: StandardQuestionStat[] = filteredStandards
      .map((standard) => {
        const b = standardBuckets.get(standard._id.toString()) ?? emptyBucket();
        const medium = mediumMap.get(standard.mediumId.toString());
        return {
          standardId: standard._id.toString(),
          standardName: standard.name,
          mediumId: standard.mediumId.toString(),
          mediumName: medium?.name ?? '',
          order: standard.order,
          total: b.total,
          active: b.active,
          inactive: b.inactive,
          sharePct: percentShare(b.total, totalBucket.total),
        };
      })
      .filter((row) => includeEmpty || row.total > 0);

    const bySubject: SubjectQuestionStat[] = filteredSubjects
      .map((subject) => {
        const subId = subject._id.toString();
        const b = subjectBuckets.get(subId) ?? emptyBucket();
        const standard = standardMap.get(subject.standardId.toString());
        const medium = standard
          ? mediumMap.get(standard.mediumId.toString())
          : undefined;
        return {
          subjectId: subId,
          subjectName: subject.name,
          standardId: subject.standardId.toString(),
          standardName: standard?.name ?? '',
          mediumId: medium?._id.toString() ?? '',
          mediumName: medium?.name ?? '',
          order: subject.order,
          total: b.total,
          active: b.active,
          inactive: b.inactive,
          chapterCount: chapterCountBySubject.get(subId) ?? 0,
          emptyChapterCount: emptyChapterCountBySubject.get(subId) ?? 0,
          sharePct: percentShare(b.total, totalBucket.total),
        };
      })
      .filter((row) => includeEmpty || row.total > 0);

    const byChapter: ChapterQuestionStat[] = filteredChapters
      .map((chapter) => {
        const chId = chapter._id.toString();
        const b = chapterBuckets.get(chId) ?? emptyBucket();
        const unassigned = unassignedTopicBuckets.get(chId)?.total ?? 0;
        const subject = subjectMap.get(chapter.subjectId.toString());
        const standard = subject
          ? standardMap.get(subject.standardId.toString())
          : undefined;
        const medium = standard
          ? mediumMap.get(standard.mediumId.toString())
          : undefined;
        return {
          chapterId: chId,
          chapterName: chapter.name,
          referenceType: chapter.referenceType,
          subjectId: chapter.subjectId.toString(),
          subjectName: subject?.name ?? '',
          standardId: standard?._id.toString() ?? '',
          standardName: standard?.name ?? '',
          mediumId: medium?._id.toString() ?? '',
          mediumName: medium?.name ?? '',
          order: chapter.order,
          total: b.total,
          active: b.active,
          inactive: b.inactive,
          unassignedTopicCount: unassigned,
          sharePct: percentShare(b.total, totalBucket.total),
        };
      })
      .filter((row) => includeEmpty || row.total > 0);

    const topicsByChapter = new Map<string, LeanTopic[]>();
    for (const topic of filteredTopics) {
      const chId = topic.chapterId.toString();
      const list = topicsByChapter.get(chId) ?? [];
      list.push(topic);
      topicsByChapter.set(chId, list);
    }

    const byTopic: TopicQuestionStat[] = [];
    for (const chapter of filteredChapters) {
      const chId = chapter._id.toString();
      const subject = subjectMap.get(chapter.subjectId.toString());
      const standard = subject
        ? standardMap.get(subject.standardId.toString())
        : undefined;
      const medium = standard
        ? mediumMap.get(standard.mediumId.toString())
        : undefined;
      const common = {
        chapterId: chId,
        chapterName: chapter.name,
        subjectId: chapter.subjectId.toString(),
        subjectName: subject?.name ?? '',
        standardId: standard?._id.toString() ?? '',
        standardName: standard?.name ?? '',
        mediumId: medium?._id.toString() ?? '',
        mediumName: medium?.name ?? '',
      };

      const chapterTopics = topicsByChapter.get(chId) ?? [];
      for (const topic of chapterTopics) {
        const b = topicBuckets.get(topic._id.toString()) ?? emptyBucket();
        if (!includeEmpty && b.total === 0) {
          continue;
        }
        byTopic.push({
          ...common,
          topicId: topic._id.toString(),
          topicName: topic.name,
          order: topic.order,
          isUnassigned: false,
          total: b.total,
          active: b.active,
          inactive: b.inactive,
          sharePct: percentShare(b.total, totalBucket.total),
        });
      }

      const unassigned = unassignedTopicBuckets.get(chId);
      if (unassigned && unassigned.total > 0) {
        byTopic.push({
          ...common,
          topicId: null,
          topicName: 'General / Unassigned Topic',
          order: 9999,
          isUnassigned: true,
          total: unassigned.total,
          active: unassigned.active,
          inactive: unassigned.inactive,
          sharePct: percentShare(unassigned.total, totalBucket.total),
        });
      }
    }

    const summary: QuestionBankSummary = {
      total: totalBucket.total,
      active: totalBucket.active,
      inactive: totalBucket.inactive,
      deleted: deletedCount,
      englishCount: totalBucket.englishCount,
      gujaratiCount: totalBucket.gujaratiCount,
      manualCount: totalBucket.manualCount,
      aiGeneratedCount: totalBucket.aiGeneratedCount,
      mediumCount: filteredMediums.length,
      standardCount: filteredStandards.length,
      subjectCount: filteredSubjects.length,
      chapterCount: filteredChapters.length,
      emptyChapterCount,
      topicCount: filteredTopics.length,
    };

    const selectedMedium = query.mediumId
      ? mediumMap.get(query.mediumId)
      : undefined;
    const selectedStandard = query.standardId
      ? standardMap.get(query.standardId)
      : undefined;
    const selectedSubject = query.subjectId
      ? subjectMap.get(query.subjectId)
      : undefined;
    const selectedChapter = query.chapterId
      ? chapterMap.get(query.chapterId)
      : undefined;

    return {
      school: {
        name: tenant?.name ?? 'School',
        city: tenant?.city ?? '',
        generatedAt: new Date().toISOString(),
      },
      filters: {
        mediumId: query.mediumId || null,
        mediumName: selectedMedium?.name ?? null,
        standardId: query.standardId || null,
        standardName: selectedStandard?.name ?? null,
        subjectId: query.subjectId || null,
        subjectName: selectedSubject?.name ?? null,
        chapterId: query.chapterId || null,
        chapterName: selectedChapter?.name ?? null,
        language,
        includeEmpty,
      },
      summary,
      byMedium,
      byStandard,
      bySubject,
      byChapter,
      byTopic,
    };
  }

  private tenantScope(auth: AuthIdentity): Types.ObjectId {
    if (!auth.tenantId) {
      throw new UnauthorizedException('School scope is missing.');
    }
    return new Types.ObjectId(auth.tenantId);
  }
}
