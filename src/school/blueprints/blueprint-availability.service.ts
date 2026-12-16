import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model, type QueryFilter } from 'mongoose';
import type { BlueprintLanguageMode } from '../../schemas/blueprint.schema.js';
import { BloomLevel } from '../../schemas/bloom-level.schema.js';
import { Chapter } from '../../schemas/chapter.schema.js';
import { DifficultyLevel } from '../../schemas/difficulty-level.schema.js';
import { Medium } from '../../schemas/medium.schema.js';
import { QuestionType } from '../../schemas/question-type.schema.js';
import { Question } from '../../schemas/question.schema.js';
import { Subject } from '../../schemas/subject.schema.js';
import { inferLanguageFromMedium } from '../shared/bilingual.utils.js';
import { ruleRequiredPoolCount } from './blueprint-calculator.js';
import type {
  AvailabilityReadiness,
  BlueprintAvailabilityReport,
  BlueprintSectionInput,
  RuleAvailabilityResult,
} from './blueprints.types.js';

@Injectable()
export class BlueprintAvailabilityService {
  constructor(
    @InjectModel(Question.name)
    private readonly questionModel: Model<Question>,
    @InjectModel(Chapter.name)
    private readonly chapterModel: Model<Chapter>,
    @InjectModel(Subject.name)
    private readonly subjectModel: Model<Subject>,
    @InjectModel(Medium.name)
    private readonly mediumModel: Model<Medium>,
    @InjectModel(QuestionType.name)
    private readonly questionTypeModel: Model<QuestionType>,
    @InjectModel(DifficultyLevel.name)
    private readonly difficultyLevelModel: Model<DifficultyLevel>,
    @InjectModel(BloomLevel.name)
    private readonly bloomLevelModel: Model<BloomLevel>,
  ) {}

  async checkAvailability(
    tenantId: Types.ObjectId,
    input: {
      mediumId: string;
      subjectId: string;
      languageMode: BlueprintLanguageMode;
      sections: BlueprintSectionInput[];
    },
  ): Promise<BlueprintAvailabilityReport> {
    const medium = await this.mediumModel
      .findOne({
        _id: new Types.ObjectId(input.mediumId),
        tenantId,
        deletedAt: null,
      })
      .select('name code')
      .lean()
      .exec();
    const sourceLang = inferLanguageFromMedium(
      medium?.name ?? '',
      medium?.code,
    );
    const otherLang = sourceLang === 'gu' ? 'en' : 'gu';

    const subjectIds = Array.from(
      new Set([
        input.subjectId,
        ...input.sections
          .map((sec) => sec.subjectId)
          .filter((id): id is string => Boolean(id)),
      ]),
    ).map((id) => new Types.ObjectId(id));

    const [subjects, allSubjectChapters, questionTypes, difficulties, blooms] =
      await Promise.all([
        this.subjectModel
          .find({ _id: { $in: subjectIds }, tenantId, deletedAt: null })
          .select('name')
          .lean()
          .exec(),
        this.chapterModel
          .find({ subjectId: { $in: subjectIds }, tenantId, deletedAt: null })
          .select('_id subjectId name order')
          .sort({ order: 1 })
          .lean()
          .exec(),
        this.questionTypeModel
          .find({ tenantId, deletedAt: null })
          .select('name')
          .lean()
          .exec(),
        this.difficultyLevelModel
          .find({ tenantId, deletedAt: null })
          .select('name')
          .lean()
          .exec(),
        this.bloomLevelModel
          .find({ tenantId, deletedAt: null })
          .select('name')
          .lean()
          .exec(),
      ]);

    const subjectNames = new Map(
      subjects.map((s) => [s._id.toString(), s.name]),
    );
    const chaptersBySubject = new Map<string, Types.ObjectId[]>();

    for (const ch of allSubjectChapters) {
      const subId = ch.subjectId.toString();
      const list = chaptersBySubject.get(subId) ?? [];

      list.push(ch._id);
      chaptersBySubject.set(subId, list);
    }

    const typeNames = new Map(
      questionTypes.map((q) => [q._id.toString(), q.name]),
    );
    const diffNames = new Map(
      difficulties.map((d) => [d._id.toString(), d.name]),
    );
    const bloomNames = new Map(blooms.map((b) => [b._id.toString(), b.name]));

    const allocatedQuestionIds = new Set<string>();
    const results: RuleAvailabilityResult[] = [];

    let totalRequiredQuestions = 0;
    let totalAvailableMatched = 0;
    let totalShortage = 0;
    let readyRulesCount = 0;
    let tightRulesCount = 0;
    let shortageRulesCount = 0;
    let hasPoolOverlap = false;

    for (const section of input.sections) {
      const effSubjectId = section.subjectId || input.subjectId;
      const effSubjectName = subjectNames.get(effSubjectId) ?? 'Subject';
      const defaultSubjectChapters = chaptersBySubject.get(effSubjectId) ?? [];

      for (const rule of section.rules) {
        const requiredCount = ruleRequiredPoolCount(rule);
        const scopedChapterIds =
          rule.chapterIds.length > 0
            ? rule.chapterIds.map((id) => new Types.ObjectId(id))
            : defaultSubjectChapters;

        let matchedIds: string[] = [];

        if (scopedChapterIds.length > 0) {
          const filter: QueryFilter<Question> = {
            tenantId,
            chapterId: { $in: scopedChapterIds },
            questionTypeId: new Types.ObjectId(rule.questionTypeId),
            status: 'active',
            deletedAt: null,
          };

          if (rule.topicIds.length > 0) {
            filter.topicId = {
              $in: rule.topicIds.map((id) => new Types.ObjectId(id)),
            };
          }

          if (rule.difficultyLevelId) {
            filter.difficultyLevelId = new Types.ObjectId(
              rule.difficultyLevelId,
            );
          }

          if (rule.bloomLevelId) {
            filter.bloomLevelId = new Types.ObjectId(rule.bloomLevelId);
          }

          const requiresPair =
            input.languageMode === 'bilingual' && rule.requireBilingualPair;

          if (requiresPair) {
            filter.translationGroupId = { $ne: null };
            const candidates = await this.questionModel
              .find(filter)
              .select('_id translationGroupId')
              .lean()
              .exec();

            const groupIds = Array.from(
              new Set(
                candidates
                  .map((c) => c.translationGroupId)
                  .filter((gid): gid is Types.ObjectId => gid !== null),
              ),
            );

            if (groupIds.length > 0) {
              const pairedGroups = await this.questionModel
                .distinct('translationGroupId', {
                  tenantId,
                  translationGroupId: { $in: groupIds },
                  language: otherLang,
                  status: 'active',
                  deletedAt: null,
                })
                .exec();
              const pairedSet = new Set(pairedGroups.map((gid) => String(gid)));

              matchedIds = candidates
                .filter(
                  (c) =>
                    c.translationGroupId !== null &&
                    pairedSet.has(c.translationGroupId.toString()),
                )
                .map((c) => c._id.toString());
            }
          } else {
            const candidates = await this.questionModel
              .find(filter)
              .select('_id')
              .lean()
              .exec();

            matchedIds = candidates.map((c) => c._id.toString());
          }
        }

        const availableCount = matchedIds.length;
        const unallocatedIds = matchedIds.filter(
          (id) => !allocatedQuestionIds.has(id),
        );

        if (unallocatedIds.length < matchedIds.length) {
          hasPoolOverlap = true;
        }

        const overlapAdjustedAvailable = unallocatedIds.length;

        for (const id of unallocatedIds.slice(0, requiredCount)) {
          allocatedQuestionIds.add(id);
        }

        const shortageCount = Math.max(
          0,
          requiredCount - overlapAdjustedAvailable,
        );
        const readiness: AvailabilityReadiness =
          shortageCount > 0
            ? 'shortage'
            : overlapAdjustedAvailable === requiredCount ||
                overlapAdjustedAvailable < Math.ceil(requiredCount * 1.25)
              ? 'tight'
              : 'ready';

        totalRequiredQuestions += requiredCount;
        totalAvailableMatched += Math.min(
          requiredCount,
          overlapAdjustedAvailable,
        );
        totalShortage += shortageCount;

        if (readiness === 'ready') {
          readyRulesCount += 1;
        } else if (readiness === 'tight') {
          tightRulesCount += 1;
        } else {
          shortageRulesCount += 1;
        }

        const suggestedAiChapterId =
          rule.chapterIds[0] ?? defaultSubjectChapters[0]?.toString() ?? null;

        results.push({
          ruleId: rule.ruleId,
          sectionKey: section.sectionKey,
          sectionTitle: section.title,
          effectiveSubjectId: effSubjectId,
          effectiveSubjectName: effSubjectName,
          questionTypeId: rule.questionTypeId,
          questionTypeName:
            typeNames.get(rule.questionTypeId) ?? 'Question Type',
          difficultyLevelId: rule.difficultyLevelId,
          difficultyLevelName: rule.difficultyLevelId
            ? (diffNames.get(rule.difficultyLevelId) ?? null)
            : null,
          bloomLevelId: rule.bloomLevelId,
          bloomLevelName: rule.bloomLevelId
            ? (bloomNames.get(rule.bloomLevelId) ?? null)
            : null,
          chapterIds: rule.chapterIds,
          requiredCount,
          availableCount,
          overlapAdjustedAvailable,
          shortageCount,
          readiness,
          suggestedAiChapterId,
        });
      }
    }

    const overallReadiness: AvailabilityReadiness =
      shortageRulesCount > 0
        ? 'shortage'
        : tightRulesCount > 0
          ? 'tight'
          : 'ready';

    return {
      overallReadiness,
      totalRequiredQuestions,
      totalAvailableMatched,
      totalShortage,
      readyRulesCount,
      tightRulesCount,
      shortageRulesCount,
      hasPoolOverlap,
      rules: results,
    };
  }
}
