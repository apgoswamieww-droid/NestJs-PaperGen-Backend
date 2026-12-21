import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Types } from 'mongoose';
import type { BlueprintChoiceMode } from '../../schemas/blueprint.schema.js';
import type {
  PaperOrAlternativeSnapshot,
  PaperQuestionItem,
  PaperSecondaryQuestionSnapshot,
  PaperSectionSnapshot,
  PaperSetVariant,
} from '../../schemas/generated-paper.schema.js';
import type { QuestionLanguage } from '../../schemas/question.schema.js';

export interface CandidateQuestionRecord {
  id: Types.ObjectId;
  chapterId: string;
  chapterName: string;
  difficultyName: string;
  bloomName: string;
  language: QuestionLanguage;
  translationGroupId: string | null;
  text: string;
  options: Array<{
    key: string;
    text: string;
    isCorrect: boolean;
    figureUrl?: string | null;
    figureSvg?: string | null;
  }>;
  answer: string;
  explanation: string;
  figureUrl?: string | null;
  figureSvg?: string | null;
  pairedQuestion: {
    id: Types.ObjectId;
    language: QuestionLanguage;
    text: string;
    options: Array<{
      key: string;
      text: string;
      isCorrect: boolean;
      figureUrl?: string | null;
      figureSvg?: string | null;
    }>;
    answer: string;
    explanation: string;
    figureUrl?: string | null;
    figureSvg?: string | null;
  } | null;
}

export interface AssemblerRuleSpec {
  sectionIndex: number;
  sectionKey: string;
  sectionTitle: string;
  sectionInstructions: string;
  sectionOrder: number;
  sectionSubjectName: string;
  choiceMode: BlueprintChoiceMode;
  ruleId: string;
  ruleOrder: number;
  questionTypeName: string;
  questionCount: number;
  marksPerQuestion: number;
  negativeMarksPerQuestion: number;
  partialMarking: boolean;
  hasInternalOr: boolean;
  candidates: CandidateQuestionRecord[];
}

export interface AssemblyOutput {
  sections: PaperSectionSnapshot[];
  warnings: string[];
}

function shuffledCopy<T>(items: readonly T[]): T[] {
  const arr = [...items];

  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i]!;

    arr[i] = arr[j]!;
    arr[j] = tmp;
  }

  return arr;
}

/**
 * Picks up to `count` candidates preferring fresh (not used in recent papers)
 * and spreading picks across distinct chapters before repeating a chapter.
 */
function pickBalancedCandidates(
  available: CandidateQuestionRecord[],
  count: number,
  recentUsedIds: ReadonlySet<string>,
): { picked: CandidateQuestionRecord[]; reusedRecent: number } {
  const fresh = shuffledCopy(
    available.filter((c) => !recentUsedIds.has(c.id.toString())),
  );
  const recent = shuffledCopy(
    available.filter((c) => recentUsedIds.has(c.id.toString())),
  );

  const pickStratified = (
    pool: CandidateQuestionRecord[],
    target: number,
  ): CandidateQuestionRecord[] => {
    if (pool.length <= target) {
      return [...pool];
    }

    const buckets = new Map<string, CandidateQuestionRecord[]>();

    for (const item of pool) {
      const list = buckets.get(item.chapterId) ?? [];

      list.push(item);
      buckets.set(item.chapterId, list);
    }

    const keys = shuffledCopy(Array.from(buckets.keys()));
    const result: CandidateQuestionRecord[] = [];

    while (result.length < target) {
      let progressed = false;

      for (const k of keys) {
        if (result.length >= target) break;

        const bucket = buckets.get(k);
        const next = bucket?.shift();

        if (next) {
          result.push(next);
          progressed = true;
        }
      }

      if (!progressed) break;
    }

    return result;
  };

  const pickedFresh = pickStratified(fresh, count);

  if (pickedFresh.length === count) {
    return { picked: pickedFresh, reusedRecent: 0 };
  }

  const remaining = count - pickedFresh.length;
  const pickedRecent = pickStratified(recent, remaining);

  return {
    picked: [...pickedFresh, ...pickedRecent],
    reusedRecent: pickedRecent.length,
  };
}

function toSecondarySnapshot(
  paired: CandidateQuestionRecord['pairedQuestion'],
): PaperSecondaryQuestionSnapshot | null {
  if (!paired) return null;

  return {
    questionId: paired.id,
    language: paired.language,
    text: paired.text,
    options: paired.options.map((o) => ({ ...o })),
    answer: paired.answer,
    explanation: paired.explanation,
    figureUrl: paired.figureUrl ?? null,
    figureSvg: paired.figureSvg ?? null,
  };
}

function toOrAlternativeSnapshot(
  alt: CandidateQuestionRecord,
): PaperOrAlternativeSnapshot {
  return {
    questionId: alt.id,
    secondaryQuestionId: alt.pairedQuestion?.id ?? null,
    chapterName: alt.chapterName,
    language: alt.language,
    text: alt.text,
    options: alt.options.map((o) => ({ ...o })),
    answer: alt.answer,
    explanation: alt.explanation,
    figureUrl: alt.figureUrl ?? null,
    figureSvg: alt.figureSvg ?? null,
    secondary: toSecondarySnapshot(alt.pairedQuestion),
  };
}

export function assemblePaperSections(
  specs: AssemblerRuleSpec[],
  recentUsedQuestionIds: ReadonlySet<string>,
): AssemblyOutput {
  const warnings: string[] = [];
  const usedQuestionIds = new Set<string>();
  const usedGroupIds = new Set<string>();

  // Most-Constrained-First allocation so narrow rules do not lose candidates to broad rules.
  const sortedForAllocation = [...specs].sort(
    (a, b) => a.candidates.length - b.candidates.length,
  );

  const pickedByRuleKey = new Map<string, CandidateQuestionRecord[]>();

  for (const spec of sortedForAllocation) {
    const needed = spec.hasInternalOr
      ? spec.questionCount * 2
      : spec.questionCount;
    const eligible = spec.candidates.filter(
      (c) =>
        !usedQuestionIds.has(c.id.toString()) &&
        (!c.translationGroupId || !usedGroupIds.has(c.translationGroupId)),
    );

    if (eligible.length < needed) {
      throw new BadRequestException(
        `Insufficient active questions in Question Bank for "${spec.sectionTitle}" (${spec.questionTypeName}): need ${needed}, found ${eligible.length}. Add or activate questions or use AI Generator first.`,
      );
    }

    const { picked, reusedRecent } = pickBalancedCandidates(
      eligible,
      needed,
      recentUsedQuestionIds,
    );

    if (reusedRecent > 0) {
      warnings.push(
        `Section "${spec.sectionTitle}" (${spec.questionTypeName}): reused ${reusedRecent} question(s) from recent papers due to limited fresh pool.`,
      );
    }

    for (const item of picked) {
      usedQuestionIds.add(item.id.toString());
      if (item.translationGroupId) {
        usedGroupIds.add(item.translationGroupId);
      }
    }

    pickedByRuleKey.set(`${spec.sectionIndex}:${spec.ruleId}`, picked);
  }

  // Reconstruct sections in canonical blueprint order & assign sequential question numbers.
  const sectionMap = new Map<number, PaperSectionSnapshot>();

  const specsInOrder = [...specs].sort(
    (a, b) => a.sectionOrder - b.sectionOrder || a.ruleOrder - b.ruleOrder,
  );

  let questionNumber = 1;

  for (const spec of specsInOrder) {
    let sec = sectionMap.get(spec.sectionIndex);

    if (!sec) {
      sec = {
        sectionKey: spec.sectionKey,
        title: spec.sectionTitle,
        instructions: spec.sectionInstructions,
        order: spec.sectionOrder,
        subjectName: spec.sectionSubjectName,
        choiceMode: spec.choiceMode,
        items: [],
      };
      sectionMap.set(spec.sectionIndex, sec);
    }

    const picked =
      pickedByRuleKey.get(`${spec.sectionIndex}:${spec.ruleId}`) ?? [];

    for (let i = 0; i < spec.questionCount; i += 1) {
      const main = picked[i];

      if (!main) break;

      const alt = spec.hasInternalOr
        ? picked[spec.questionCount + i]
        : undefined;

      const item: PaperQuestionItem = {
        slotId: `slot-${randomUUID().slice(0, 8)}`,
        questionNumber,
        ruleId: spec.ruleId,
        questionId: main.id,
        secondaryQuestionId: main.pairedQuestion?.id ?? null,
        questionTypeName: spec.questionTypeName,
        chapterName: main.chapterName,
        difficultyName: main.difficultyName,
        bloomName: main.bloomName,
        marks: spec.marksPerQuestion,
        negativeMarks: spec.negativeMarksPerQuestion,
        partialMarking: spec.partialMarking,
        language: main.language,
        text: main.text,
        options: main.options.map((o) => ({ ...o })),
        answer: main.answer,
        explanation: main.explanation,
        figureUrl: main.figureUrl ?? null,
        figureSvg: main.figureSvg ?? null,
        secondary: toSecondarySnapshot(main.pairedQuestion),
        orAlternative: alt ? toOrAlternativeSnapshot(alt) : null,
        optionsLayout: 'auto',
        optionsCustomLayout: null,
      };

      sec.items.push(item);
      questionNumber += 1;
    }
  }

  const sections = Array.from(sectionMap.values()).sort(
    (a, b) => a.order - b.order,
  );

  return { sections, warnings };
}

export function buildPaperSets(
  sections: PaperSectionSnapshot[],
  setCount: number,
  shuffleOptions: boolean,
): PaperSetVariant[] {
  const clampedCount = Math.min(4, Math.max(1, Math.trunc(setCount)));
  const canonicalOrder = sections.flatMap((sec) =>
    sec.items.map((item) => item.slotId),
  );
  const variants: PaperSetVariant[] = [
    {
      setCode: 'A',
      slotOrder: canonicalOrder,
      optionOrders: {},
    },
  ];

  for (let sIdx = 1; sIdx < clampedCount; sIdx += 1) {
    const setCode = String.fromCharCode(65 + sIdx);
    const slotOrder: string[] = [];
    const optionOrders: Record<string, string[]> = {};

    for (const sec of sections) {
      // Group slots by blueprint ruleId within section so marking/type blocks stay coherent,
      // while scrambling question order inside each rule block.
      const ruleGroups: string[][] = [];
      let currentRuleId: string | null = null;

      for (const item of sec.items) {
        if (item.ruleId !== currentRuleId || ruleGroups.length === 0) {
          currentRuleId = item.ruleId;
          ruleGroups.push([item.slotId]);
        } else {
          ruleGroups[ruleGroups.length - 1]!.push(item.slotId);
        }

        if (shuffleOptions && item.options.length > 1) {
          optionOrders[item.slotId] = shuffledCopy(
            item.options.map((o) => o.key),
          );
        }
      }

      for (const group of ruleGroups) {
        const scrambled = group.length > 1 ? shuffledCopy(group) : [...group];

        slotOrder.push(...scrambled);
      }
    }

    variants.push({
      setCode,
      slotOrder,
      optionOrders,
    });
  }

  return variants;
}

export function renumberSectionItems(sections: PaperSectionSnapshot[]): void {
  let num = 1;

  for (const sec of sections) {
    for (const item of sec.items) {
      item.questionNumber = num;
      num += 1;
    }
  }
}

export function buildPaperItemFromCandidate(
  existing: PaperQuestionItem,
  replacement: CandidateQuestionRecord,
): PaperQuestionItem {
  return {
    slotId: existing.slotId,
    questionNumber: existing.questionNumber,
    ruleId: existing.ruleId,
    questionId: replacement.id,
    secondaryQuestionId: replacement.pairedQuestion?.id ?? null,
    questionTypeName: existing.questionTypeName,
    chapterName: replacement.chapterName,
    difficultyName: replacement.difficultyName,
    bloomName: replacement.bloomName,
    marks: existing.marks,
    negativeMarks: existing.negativeMarks,
    partialMarking: existing.partialMarking,
    language: replacement.language,
    text: replacement.text,
    options: replacement.options.map((o) => ({
      key: o.key,
      text: o.text,
      isCorrect: o.isCorrect,
      figureUrl: o.figureUrl ?? null,
      figureSvg: o.figureSvg ?? null,
    })),
    answer: replacement.answer,
    explanation: replacement.explanation,
    figureUrl: replacement.figureUrl ?? null,
    figureSvg: replacement.figureSvg ?? null,
    secondary: toSecondarySnapshot(replacement.pairedQuestion),
    orAlternative: existing.orAlternative,
    optionsLayout: 'auto',
    optionsCustomLayout: null,
  };
}

export function buildOrAlternativeFromCandidate(
  replacement: CandidateQuestionRecord,
): PaperOrAlternativeSnapshot {
  return toOrAlternativeSnapshot(replacement);
}
