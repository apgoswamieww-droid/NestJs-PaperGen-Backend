import { BadRequestException } from '@nestjs/common';
import type { BlueprintStatus } from '../../schemas/blueprint.schema.js';
import type {
  BlueprintComputedMetrics,
  BlueprintRuleInput,
  BlueprintSectionInput,
  MatrixBreakdownEntry,
} from './blueprints.types.js';

export interface CalculatorLookup {
  subjects: Map<string, string>;
  chapters: Map<string, string>;
  questionTypes: Map<string, string>;
  difficultyLevels: Map<string, string>;
  bloomLevels: Map<string, string>;
}

function roundMarks(value: number): number {
  return Math.round(value * 100) / 100;
}

export function ruleEffectiveMarks(rule: BlueprintRuleInput): number {
  return roundMarks(rule.attemptCount * rule.marksPerQuestion);
}

export function ruleRequiredPoolCount(rule: BlueprintRuleInput): number {
  return rule.hasInternalOr ? rule.questionCount * 2 : rule.questionCount;
}

export function validateBlueprintSections(
  sections: BlueprintSectionInput[],
  declaredTotalMarks: number,
  targetStatus: BlueprintStatus,
  passingMarks: number | null,
): void {
  if (passingMarks !== null && passingMarks > declaredTotalMarks) {
    throw new BadRequestException(
      'Passing marks cannot exceed total blueprint marks.',
    );
  }

  for (const section of sections) {
    for (const rule of section.rules) {
      if (rule.attemptCount > rule.questionCount) {
        throw new BadRequestException(
          `Section "${section.title}": attemptCount (${rule.attemptCount}) cannot exceed questionCount (${rule.questionCount}).`,
        );
      }

      if (
        section.choiceMode === 'all_compulsory' &&
        rule.attemptCount !== rule.questionCount
      ) {
        throw new BadRequestException(
          `Section "${section.title}" uses All Compulsory mode, so attemptCount must equal questionCount.`,
        );
      }

      if (
        section.choiceMode === 'internal_or_pairs' &&
        rule.attemptCount !== rule.questionCount
      ) {
        throw new BadRequestException(
          `Section "${section.title}" uses Internal OR pairs, so attemptCount must equal questionCount.`,
        );
      }

      if (rule.negativeMarksPerQuestion > rule.marksPerQuestion * 2) {
        throw new BadRequestException(
          `Section "${section.title}": negative marks (${rule.negativeMarksPerQuestion}) look too high compared to marksPerQuestion (${rule.marksPerQuestion}).`,
        );
      }
    }
  }

  if (targetStatus === 'active') {
    if (sections.length === 0) {
      throw new BadRequestException(
        'An Active blueprint must contain at least one section.',
      );
    }

    const emptySection = sections.find((sec) => sec.rules.length === 0);

    if (emptySection) {
      throw new BadRequestException(
        `Section "${emptySection.title}" must contain at least one question rule before activating.`,
      );
    }

    const computedTotal = roundMarks(
      sections.reduce(
        (sum, sec) =>
          sum +
          sec.rules.reduce((rSum, rule) => rSum + ruleEffectiveMarks(rule), 0),
        0,
      ),
    );

    if (Math.abs(computedTotal - declaredTotalMarks) > 0.01) {
      throw new BadRequestException(
        `Section marks (${computedTotal}) must equal Total Marks (${declaredTotalMarks}) before activating this blueprint.`,
      );
    }
  }
}

export function computeBlueprintMetrics(
  sections: BlueprintSectionInput[],
  declaredTotalMarks: number,
  primarySubjectId: string,
  lookup: CalculatorLookup,
): BlueprintComputedMetrics {
  let computedTotalMarks = 0;
  let totalPaperQuestions = 0;
  let totalAttemptableQuestions = 0;
  let totalRequiredPoolQuestions = 0;
  let hasNegativeMarking = false;

  const schemes = new Set<string>();
  const bySubjectMap = new Map<string, MatrixBreakdownEntry>();
  const byTypeMap = new Map<string, MatrixBreakdownEntry>();
  const byDifficultyMap = new Map<string, MatrixBreakdownEntry>();
  const byBloomMap = new Map<string, MatrixBreakdownEntry>();
  const byChapterMap = new Map<string, MatrixBreakdownEntry>();

  const accumulate = (
    map: Map<string, MatrixBreakdownEntry>,
    id: string,
    label: string,
    qCount: number,
    aCount: number,
    marks: number,
  ): void => {
    const existing = map.get(id);

    if (existing) {
      existing.questionCount += qCount;
      existing.attemptCount += aCount;
      existing.marks = roundMarks(existing.marks + marks);
      return;
    }

    map.set(id, {
      id,
      label,
      questionCount: qCount,
      attemptCount: aCount,
      marks: roundMarks(marks),
      percent: 0,
    });
  };

  for (const section of sections) {
    const effSubjectId = section.subjectId || primarySubjectId;
    const effSubjectName =
      lookup.subjects.get(effSubjectId) ?? 'Primary Subject';

    for (const rule of section.rules) {
      const effMarks = ruleEffectiveMarks(rule);
      const reqPool = ruleRequiredPoolCount(rule);

      computedTotalMarks = roundMarks(computedTotalMarks + effMarks);
      totalPaperQuestions += rule.questionCount;
      totalAttemptableQuestions += rule.attemptCount;
      totalRequiredPoolQuestions += reqPool;

      if (rule.negativeMarksPerQuestion > 0) {
        hasNegativeMarking = true;
      }

      const schemeStr =
        rule.negativeMarksPerQuestion > 0
          ? `+${rule.marksPerQuestion} / -${rule.negativeMarksPerQuestion}`
          : `+${rule.marksPerQuestion} / 0`;
      schemes.add(schemeStr);

      accumulate(
        bySubjectMap,
        effSubjectId,
        effSubjectName,
        rule.questionCount,
        rule.attemptCount,
        effMarks,
      );

      accumulate(
        byTypeMap,
        rule.questionTypeId,
        lookup.questionTypes.get(rule.questionTypeId) ?? 'Question Type',
        rule.questionCount,
        rule.attemptCount,
        effMarks,
      );

      const diffId = rule.difficultyLevelId ?? 'any';
      const diffLabel = rule.difficultyLevelId
        ? (lookup.difficultyLevels.get(rule.difficultyLevelId) ?? 'Difficulty')
        : 'Mixed / Any Difficulty';
      accumulate(
        byDifficultyMap,
        diffId,
        diffLabel,
        rule.questionCount,
        rule.attemptCount,
        effMarks,
      );

      const bloomId = rule.bloomLevelId ?? 'any';
      const bloomLabel = rule.bloomLevelId
        ? (lookup.bloomLevels.get(rule.bloomLevelId) ?? 'Bloom Level')
        : 'Mixed / Any Bloom';
      accumulate(
        byBloomMap,
        bloomId,
        bloomLabel,
        rule.questionCount,
        rule.attemptCount,
        effMarks,
      );

      if (rule.chapterIds.length === 0) {
        accumulate(
          byChapterMap,
          `all:${effSubjectId}`,
          `All Chapters (${effSubjectName})`,
          rule.questionCount,
          rule.attemptCount,
          effMarks,
        );
      } else {
        const splitMarks = roundMarks(effMarks / rule.chapterIds.length);
        const splitQ = roundMarks(rule.questionCount / rule.chapterIds.length);
        const splitA = roundMarks(rule.attemptCount / rule.chapterIds.length);

        for (const chapId of rule.chapterIds) {
          accumulate(
            byChapterMap,
            chapId,
            lookup.chapters.get(chapId) ?? 'Chapter',
            splitQ,
            splitA,
            splitMarks,
          );
        }
      }
    }
  }

  const denominator =
    computedTotalMarks > 0
      ? computedTotalMarks
      : Math.max(1, declaredTotalMarks);

  const finalizeList = (
    map: Map<string, MatrixBreakdownEntry>,
  ): MatrixBreakdownEntry[] =>
    Array.from(map.values())
      .map((item) => ({
        ...item,
        percent: Math.round((item.marks / denominator) * 1000) / 10,
      }))
      .sort((a, b) => b.marks - a.marks);

  const marksDifference = roundMarks(declaredTotalMarks - computedTotalMarks);
  const schemeList = Array.from(schemes);
  const markingSummary =
    schemeList.length === 0
      ? 'No rules added'
      : schemeList.length <= 2
        ? schemeList.join(', ')
        : `${schemeList.slice(0, 2).join(', ')} (+${schemeList.length - 2} more)`;

  return {
    computedTotalMarks,
    marksDifference,
    marksBalanced: Math.abs(marksDifference) <= 0.01 && computedTotalMarks > 0,
    totalPaperQuestions,
    totalAttemptableQuestions,
    totalRequiredPoolQuestions,
    hasNegativeMarking,
    markingSummary,
    bySubject: finalizeList(bySubjectMap),
    byQuestionType: finalizeList(byTypeMap),
    byDifficulty: finalizeList(byDifficultyMap),
    byBloom: finalizeList(byBloomMap),
    byChapter: finalizeList(byChapterMap),
  };
}
