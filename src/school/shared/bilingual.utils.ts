import type { QuestionLanguage } from '../../schemas/question.schema.js';

export const EQUIVALENCE_KEY_PATTERN = /^[a-z0-9][a-z0-9._:-]{0,79}$/i;
export const MEDIUM_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{0,15}$/i;

export function trimTransform({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export function nullableLowerTransform({ value }: { value: unknown }): unknown {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  if (typeof value !== 'string') {
    return value;
  }

  const next = value.trim().toLowerCase();

  return next === '' ? null : next;
}

export function inferMediumCode(
  name: string,
  explicitCode?: string | null,
): string | null {
  if (typeof explicitCode === 'string' && explicitCode.trim() !== '') {
    return explicitCode.trim().toLowerCase();
  }

  const normalized = name.trim().toLowerCase();

  if (
    normalized === 'en' ||
    normalized.includes('english') ||
    normalized.includes('અંગ્રેજી')
  ) {
    return 'en';
  }

  if (
    normalized === 'gu' ||
    normalized.includes('gujarati') ||
    normalized.includes('ગુજરાતી')
  ) {
    return 'gu';
  }

  if (
    normalized === 'hi' ||
    normalized.includes('hindi') ||
    normalized.includes('હિન્દી')
  ) {
    return 'hi';
  }

  return null;
}

export function inferLanguageFromMedium(
  mediumName: string,
  mediumCode?: string | null,
): QuestionLanguage {
  const code = inferMediumCode(mediumName, mediumCode);

  if (code === 'gu') {
    return 'gu';
  }

  return 'en';
}

export function normalizeEquivalenceKey(value?: string | null): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim().toLowerCase();

  return trimmed === '' ? null : trimmed;
}

export function buildStandardEquivalenceKey(order: number): string {
  return `std-${order}`;
}

export function buildSubjectEquivalenceKey(
  standardOrder: number,
  subjectOrder: number,
): string {
  return `std-${standardOrder}-sub-${subjectOrder}`;
}

export function buildChapterEquivalenceKey(
  standardOrder: number,
  subjectOrder: number,
  chapterOrder: number,
): string {
  return `std-${standardOrder}-sub-${subjectOrder}-ch-${chapterOrder}`;
}

export function buildTopicEquivalenceKey(
  standardOrder: number,
  subjectOrder: number,
  chapterOrder: number,
  topicOrder: number,
): string {
  return `std-${standardOrder}-sub-${subjectOrder}-ch-${chapterOrder}-t-${topicOrder}`;
}
