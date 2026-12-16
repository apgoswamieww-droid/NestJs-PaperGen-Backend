import type { QuestionLanguage } from '../../schemas/question.schema.js';
import type { TextbookLanguage } from '../../schemas/textbook.schema.js';

export interface PlannerTextbook {
  id: string;
  title: string;
  language: TextbookLanguage;
  standardOrder: number;
  subjectName: string;
  subjectKey: string;
  chaptersMap: Array<{
    chapterOrder: number;
    title: string;
    equivalenceKey: string | null;
    startPage: number;
    endPage: number;
  }>;
}

export interface PlannerMedium {
  id: string;
  name: string;
  language: QuestionLanguage;
}

export interface PlannerStandard {
  id: string;
  name: string;
  mediumId: string;
  order: number;
  equivalenceKey?: string | null;
}

export interface PlannerSubject {
  id: string;
  name: string;
  nameKey: string;
  standardId: string;
  order: number;
}

export interface PlannerChapter {
  id: string;
  name: string;
  subjectId: string;
  order: number;
  equivalenceKey: string | null;
}

export interface PlannerTopic {
  id: string;
  name: string;
  chapterId: string;
  order: number;
}

export interface PlannerTaxonomyOption {
  id: string;
  name: string;
  order: number;
}

export interface PlannerWeight {
  id: string;
  weight: number;
}

export interface ExistingQuestionBucket {
  chapterId: string;
  topicId: string | null;
  difficultyLevelId: string;
  bloomLevelId: string | null;
  count: number;
}

export interface PlannedAutoMcqSlot {
  textbookId: string;
  textbookTitle: string;
  language: QuestionLanguage;
  mediumId: string;
  mediumName: string;
  standardId: string;
  standardName: string;
  subjectId: string;
  subjectName: string;
  chapterId: string;
  chapterName: string;
  chapterOrder: number;
  pageStart: number | null;
  pageEnd: number | null;
  topicId: string | null;
  topicName: string | null;
  difficultyLevelId: string;
  difficultyName: string;
  bloomLevelId: string | null;
  bloomName: string | null;
  count: number;
}

export interface PlanAutoMcqInput {
  totalQuestions: number;
  cursorIndex: number;
  textbooks: PlannerTextbook[];
  mediums: PlannerMedium[];
  standards: PlannerStandard[];
  subjects: PlannerSubject[];
  chapters: PlannerChapter[];
  topics: PlannerTopic[];
  difficulties: PlannerTaxonomyOption[];
  blooms: PlannerTaxonomyOption[];
  difficultyWeights: PlannerWeight[];
  bloomWeights: PlannerWeight[];
  allowedMediumIds?: string[];
  allowedStandardIds?: string[];
  allowedSubjectIds?: string[];
  existingCounts: ExistingQuestionBucket[];
}

export interface PlanAutoMcqResult {
  matchedSubjectCount: number;
  matchedChapterCount: number;
  slots: PlannedAutoMcqSlot[];
  nextCursorIndex: number;
}

interface CurriculumCandidate {
  textbook: PlannerTextbook;
  language: QuestionLanguage;
  medium: PlannerMedium;
  standard: PlannerStandard;
  subject: PlannerSubject;
  chapter: PlannerChapter;
  pageStart: number | null;
  pageEnd: number | null;
  topic: PlannerTopic | null;
  existingCount: number;
}

function pickDeficitTaxonomy(
  options: readonly PlannerTaxonomyOption[],
  weights: readonly PlannerWeight[],
  actualCounts: ReadonlyMap<string, number>,
  totalSoFar: number,
  rotationSeed: number,
): PlannerTaxonomyOption | null {
  if (options.length === 0) {
    return null;
  }

  const weightMap = new Map(
    weights.filter((w) => w.weight > 0).map((w) => [w.id, w.weight]),
  );
  const hasCustomWeights = weightMap.size > 0;
  const activePool = hasCustomWeights
    ? options.filter((o) => (weightMap.get(o.id) ?? 0) > 0)
    : [...options];
  const pool = activePool.length > 0 ? activePool : [...options];

  const totalWeight = hasCustomWeights
    ? pool.reduce((sum, o) => sum + (weightMap.get(o.id) ?? 0), 0)
    : pool.length;

  let bestOption = pool[rotationSeed % pool.length];
  let bestScore = -Infinity;

  for (let i = 0; i < pool.length; i += 1) {
    const idx = (i + rotationSeed) % pool.length;
    const option = pool[idx];
    const targetRatio = hasCustomWeights
      ? (weightMap.get(option.id) ?? 0) / Math.max(1, totalWeight)
      : 1 / pool.length;
    const actualCount = actualCounts.get(option.id) ?? 0;
    const actualRatio = totalSoFar > 0 ? actualCount / totalSoFar : 0;
    const deficit = targetRatio - actualRatio;

    if (deficit > bestScore + 1e-6) {
      bestScore = deficit;
      bestOption = option;
    }
  }

  return bestOption;
}

const ROMAN_GRADES: Readonly<Record<string, number>> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
  xi: 11,
  xii: 12,
};

const SUBJECT_SYNONYMS: Readonly<Record<string, string>> = {
  math: 'mathematics',
  maths: 'mathematics',
  phy: 'physics',
  chem: 'chemistry',
  bio: 'biology',
  sci: 'science',
  eng: 'english',
  guj: 'gujarati',
  comp: 'computer',
  cs: 'computer',
  eco: 'economics',
  acc: 'accountancy',
  accounts: 'accountancy',
  stat: 'statistics',
  stats: 'statistics',
  soc: 'social',
};

export function extractStandardNumber(
  standard: PlannerStandard,
): number | null {
  if (standard.equivalenceKey) {
    const eqMatch = /^std-(\d{1,2})$/i.exec(standard.equivalenceKey.trim());
    if (eqMatch) {
      const parsed = Number.parseInt(eqMatch[1], 10);
      if (parsed >= 1 && parsed <= 12) {
        return parsed;
      }
    }
  }

  const arabicMatch =
    /(?:^|[^\p{N}])(1[0-2]|[1-9])(?:th|st|nd|rd)?(?:[^\p{N}]|$)/u.exec(
      standard.name.trim(),
    );
  if (arabicMatch) {
    return Number.parseInt(arabicMatch[1], 10);
  }

  const romanMatch = /\b(xii|xi|x|ix|viii|vii|vi|v|iv|iii|ii|i)\b/i.exec(
    standard.name.trim(),
  );
  if (romanMatch) {
    return ROMAN_GRADES[romanMatch[1].toLowerCase()] ?? null;
  }

  return null;
}

export function standardMatchesTextbook(
  standard: PlannerStandard,
  textbook: PlannerTextbook,
): boolean {
  const grade = extractStandardNumber(standard);
  return grade !== null
    ? grade === textbook.standardOrder
    : standard.order === textbook.standardOrder;
}

function normalizeSubjectTokens(raw: string): string[] {
  const stripped = raw
    .trim()
    .toLowerCase()
    .replace(/^std-\d+-/i, '');
  const parts = stripped
    .split(/[^\p{L}\p{N}]+/u)
    .map((token) => SUBJECT_SYNONYMS[token] ?? token)
    .filter((token) => token.length > 0 && token !== 'and');
  return parts;
}

export function subjectMatchesTextbook(
  subject: PlannerSubject,
  textbook: PlannerTextbook,
): boolean {
  const subjectTokens = normalizeSubjectTokens(subject.name || subject.nameKey);
  const bookTokens = normalizeSubjectTokens(
    textbook.subjectName || textbook.subjectKey,
  );

  if (subjectTokens.length === 0 || bookTokens.length === 0) {
    return false;
  }

  const sJoined = subjectTokens.join(' ');
  const bJoined = bookTokens.join(' ');

  if (
    sJoined === bJoined ||
    sJoined.includes(bJoined) ||
    bJoined.includes(sJoined)
  ) {
    return true;
  }

  return subjectTokens.some(
    (token) => token.length >= 3 && bookTokens.includes(token),
  );
}

export function planAutoMcqSlots(input: PlanAutoMcqInput): PlanAutoMcqResult {
  if (input.totalQuestions <= 0 || input.difficulties.length === 0) {
    return {
      matchedSubjectCount: 0,
      matchedChapterCount: 0,
      slots: [],
      nextCursorIndex: input.cursorIndex,
    };
  }

  const mediumFilter =
    input.allowedMediumIds && input.allowedMediumIds.length > 0
      ? new Set(input.allowedMediumIds)
      : null;
  const standardFilter =
    input.allowedStandardIds && input.allowedStandardIds.length > 0
      ? new Set(input.allowedStandardIds)
      : null;
  const subjectFilter =
    input.allowedSubjectIds && input.allowedSubjectIds.length > 0
      ? new Set(input.allowedSubjectIds)
      : null;

  const mediumMap = new Map(input.mediums.map((m) => [m.id, m]));
  const standardMap = new Map(input.standards.map((s) => [s.id, s]));

  const topicCountMap = new Map<string, number>();
  const chapterCountMap = new Map<string, number>();
  const difficultyTotals = new Map<string, number>();
  const bloomTotals = new Map<string, number>();
  let globalMcqTotal = 0;

  for (const bucket of input.existingCounts) {
    const tKey = `${bucket.chapterId}::${bucket.topicId ?? 'none'}`;
    topicCountMap.set(tKey, (topicCountMap.get(tKey) ?? 0) + bucket.count);
    chapterCountMap.set(
      bucket.chapterId,
      (chapterCountMap.get(bucket.chapterId) ?? 0) + bucket.count,
    );
    difficultyTotals.set(
      bucket.difficultyLevelId,
      (difficultyTotals.get(bucket.difficultyLevelId) ?? 0) + bucket.count,
    );
    if (bucket.bloomLevelId) {
      bloomTotals.set(
        bucket.bloomLevelId,
        (bloomTotals.get(bucket.bloomLevelId) ?? 0) + bucket.count,
      );
    }
    globalMcqTotal += bucket.count;
  }

  const topicsByChapter = new Map<string, PlannerTopic[]>();
  for (const topic of input.topics) {
    const arr = topicsByChapter.get(topic.chapterId) ?? [];
    arr.push(topic);
    topicsByChapter.set(topic.chapterId, arr);
  }

  const candidates: CurriculumCandidate[] = [];
  const matchedSubjects = new Set<string>();
  const matchedChapters = new Set<string>();

  for (const subject of input.subjects) {
    if (subjectFilter && !subjectFilter.has(subject.id)) {
      continue;
    }

    const standard = standardMap.get(subject.standardId);
    if (!standard || (standardFilter && !standardFilter.has(standard.id))) {
      continue;
    }

    const medium = mediumMap.get(standard.mediumId);
    if (!medium || (mediumFilter && !mediumFilter.has(medium.id))) {
      continue;
    }

    const matchingBooks = input.textbooks.filter(
      (book) =>
        book.language === medium.language &&
        standardMatchesTextbook(standard, book) &&
        subjectMatchesTextbook(subject, book),
    );
    if (matchingBooks.length === 0) {
      continue;
    }

    matchedSubjects.add(subject.id);
    const book = matchingBooks[0];
    const subjectChapters = input.chapters.filter(
      (ch) => ch.subjectId === subject.id,
    );

    for (const chapter of subjectChapters) {
      matchedChapters.add(chapter.id);

      const mappedRange =
        book.chaptersMap.find(
          (range) =>
            (chapter.equivalenceKey !== null &&
              range.equivalenceKey === chapter.equivalenceKey) ||
            range.chapterOrder === chapter.order,
        ) ?? null;

      const chapterTopics = topicsByChapter.get(chapter.id) ?? [];

      if (chapterTopics.length > 0) {
        for (const topic of chapterTopics) {
          const existing = topicCountMap.get(`${chapter.id}::${topic.id}`) ?? 0;
          candidates.push({
            textbook: book,
            language: medium.language,
            medium,
            standard,
            subject,
            chapter,
            pageStart: mappedRange?.startPage ?? null,
            pageEnd: mappedRange?.endPage ?? null,
            topic,
            existingCount: existing,
          });
        }
      } else {
        const existing = chapterCountMap.get(chapter.id) ?? 0;
        candidates.push({
          textbook: book,
          language: medium.language,
          medium,
          standard,
          subject,
          chapter,
          pageStart: mappedRange?.startPage ?? null,
          pageEnd: mappedRange?.endPage ?? null,
          topic: null,
          existingCount: existing,
        });
      }
    }
  }

  if (candidates.length === 0) {
    return {
      matchedSubjectCount: matchedSubjects.size,
      matchedChapterCount: 0,
      slots: [],
      nextCursorIndex: input.cursorIndex,
    };
  }

  // Sort candidates by lowest existing question count first, rotating ties via cursorIndex
  const rotated = candidates.map((item, idx) => ({
    item,
    tieOrder:
      (idx - (input.cursorIndex % candidates.length) + candidates.length) %
      candidates.length,
  }));
  rotated.sort((a, b) => {
    if (a.item.existingCount !== b.item.existingCount) {
      return a.item.existingCount - b.item.existingCount;
    }
    return a.tieOrder - b.tieOrder;
  });

  const sortedCandidates = rotated.map((r) => r.item);
  const perSlotCount = input.totalQuestions >= 4 ? 2 : 1;
  const maxSlots = Math.ceil(input.totalQuestions / perSlotCount);
  const slots: PlannedAutoMcqSlot[] = [];

  let remaining = input.totalQuestions;
  for (let i = 0; i < maxSlots && remaining > 0; i += 1) {
    const candidate = sortedCandidates[i % sortedCandidates.length];
    const count = Math.min(perSlotCount, remaining);
    remaining -= count;

    const difficulty = pickDeficitTaxonomy(
      input.difficulties,
      input.difficultyWeights,
      difficultyTotals,
      globalMcqTotal,
      i + input.cursorIndex,
    );
    if (!difficulty) {
      continue;
    }

    const bloom = pickDeficitTaxonomy(
      input.blooms,
      input.bloomWeights,
      bloomTotals,
      globalMcqTotal,
      i + input.cursorIndex,
    );

    difficultyTotals.set(
      difficulty.id,
      (difficultyTotals.get(difficulty.id) ?? 0) + count,
    );
    if (bloom) {
      bloomTotals.set(bloom.id, (bloomTotals.get(bloom.id) ?? 0) + count);
    }
    globalMcqTotal += count;

    slots.push({
      textbookId: candidate.textbook.id,
      textbookTitle: candidate.textbook.title,
      language: candidate.language,
      mediumId: candidate.medium.id,
      mediumName: candidate.medium.name,
      standardId: candidate.standard.id,
      standardName: candidate.standard.name,
      subjectId: candidate.subject.id,
      subjectName: candidate.subject.name,
      chapterId: candidate.chapter.id,
      chapterName: candidate.chapter.name,
      chapterOrder: candidate.chapter.order,
      pageStart: candidate.pageStart,
      pageEnd: candidate.pageEnd,
      topicId: candidate.topic?.id ?? null,
      topicName: candidate.topic?.name ?? null,
      difficultyLevelId: difficulty.id,
      difficultyName: difficulty.name,
      bloomLevelId: bloom?.id ?? null,
      bloomName: bloom?.name ?? null,
      count,
    });
  }

  return {
    matchedSubjectCount: matchedSubjects.size,
    matchedChapterCount: matchedChapters.size,
    slots,
    nextCursorIndex:
      (input.cursorIndex + Math.min(slots.length, sortedCandidates.length)) %
      Math.max(1, sortedCandidates.length),
  };
}
