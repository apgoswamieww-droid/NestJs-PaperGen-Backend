import { ServiceUnavailableException } from '@nestjs/common';
import type {
  LlmChatContentPart,
  LlmChatMessage,
} from '../../shared/llm-router.service.js';
import { extractJsonSlice } from '../../shared/llm-router.service.js';
import { sanitizeFigureSvg } from '../../questions/figure-svg.sanitizer.js';
import type { QuestionOptionRecord } from '../../questions/questions.types.js';
import type {
  GeneratedQuestionDraftContent,
  QuestionFormatKind,
  QuestionGeneratorRequest,
} from '../ai-questions.types.js';

const LANGUAGE_NAME: Record<'en' | 'gu', string> = {
  en: 'English',
  gu: 'Gujarati (ગુજરાતી)',
};

export function classifyQuestionFormat(
  questionTypeName: string,
): QuestionFormatKind {
  const lower = questionTypeName.trim().toLowerCase();

  if (
    lower.includes('mcq') ||
    lower.includes('multiple choice') ||
    lower.includes('objective') ||
    lower.includes('બહુવિકલ્પ')
  ) {
    return 'mcq';
  }

  if (
    lower.includes('true') ||
    lower.includes('false') ||
    lower.includes('સાચું') ||
    lower.includes('ખોટું')
  ) {
    return 'true_false';
  }

  return 'descriptive';
}

export function buildGenerationMessages(
  input: QuestionGeneratorRequest,
): LlmChatMessage[] {
  const systemLines = [
    `You are an expert NCERT / GSEB academic exam paper setter generating high-quality school questions in ${LANGUAGE_NAME[input.language]}.`,
    `Medium: ${input.mediumName}`,
    `Standard / Class: ${input.standardName}`,
    `Subject: ${input.subjectName}`,
    `Chapter: ${input.chapterName}`,
    ...(input.topicName ? [`Topic: ${input.topicName}`] : []),
    `Question Type: ${input.questionTypeName}`,
    `Difficulty Level: ${input.difficultyName}`,
    ...(input.bloomName ? [`Bloom Taxonomy Level: ${input.bloomName}`] : []),
    '',
    'Strict Generation Rules:',
    `1. Generate EXACTLY ${input.count} distinct, accurate, board-exam quality question(s) written strictly in ${LANGUAGE_NAME[input.language]}.`,
    input.language === 'gu'
      ? '2. Use standard NCERT/GSEB Gujarati textbook terminology and natural Gujarati grammar. Only keep mathematical symbols, chemical formulas, units, and LaTeX commands inside math delimiters.'
      : '2. Use crisp, unambiguous NCERT/CBSE academic English phrasing.',
    '3. Wrap EVERY mathematical equation, fraction, exponent, symbol, or formula in LaTeX delimiters: $...$ for inline math or $$...$$ for display math. Escape JSON backslashes properly (e.g., "\\\\frac{1}{2}").',
    formatRuleFor(input.format, input.language),
    '5. Provide a clear, concise solution/justification in "explanation" for teachers and answer keys.',
    '6. Provide 1 to 4 concise topical keywords in "tags" (lowercase strings).',
    ...(input.includeDiagrams && input.mode !== 'figure_vision'
      ? [
          '7. DIAGRAM REQUIREMENT: Every question SHOULD include a clean, labeled academic vector diagram in "figureSvg" (<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 220">...</svg> with crisp #0f172a strokes, clear numeric/letter labels, no <script> tags). Use "figureSvg" on individual options too when options themselves are visual diagrams. Set "figureSvg" to null only if a diagram cannot help.',
        ]
      : []),
    ...(input.mode === 'figure_vision'
      ? [
          '7. FIGURE-BASED GENERATION: Examine the provided textbook/curriculum diagram carefully. Every question MUST directly refer to and depend on the visible figure, labels, measurements, or structure shown in the diagram. Do NOT include "figureSvg" (keep null), because the uploaded figure will be attached automatically.',
        ]
      : []),
    '8. Respond with ONLY valid JSON matching exactly:',
    '   {"questions": [{"text": string, "options": [{"key": "A", "text": string, "isCorrect": boolean, "figureSvg": string | null}], "answer": string, "explanation": string, "tags": string[], "figureSvg": string | null, "sourcePage": number | null}]}',
    '   Do NOT wrap output in commentary outside the JSON.',
  ];

  const userPayload: Record<string, unknown> = {
    mode: input.mode,
    count: input.count,
    language: input.language,
    questionType: input.questionTypeName,
    difficulty: input.difficultyName,
    bloomLevel: input.bloomName,
    customInstructions: input.customPrompt || undefined,
  };

  if (input.mode === 'context' && input.contextText.trim() !== '') {
    userPayload['referenceContext'] = input.contextText.trim();
    userPayload['contextRule'] =
      'Base every generated question strictly on facts, concepts, or formulas present in referenceContext.';
  }

  if (
    input.mode === 'textbook_rag' &&
    input.ragExcerpts &&
    input.ragExcerpts.length > 0
  ) {
    userPayload['textbookExcerpts'] = input.ragExcerpts.map((excerpt) => ({
      pageNumber: excerpt.pageNumber,
      heading: excerpt.heading,
      content: excerpt.content,
    }));
    userPayload['ragRule'] =
      'Generate questions strictly grounded in textbookExcerpts. Set "sourcePage" to the integer pageNumber of the excerpt used.';
  }

  if (input.mode === 'variation' && input.sourceQuestion) {
    userPayload['sourceQuestion'] = input.sourceQuestion;
    userPayload['variationRule'] =
      'Create fresh conceptual variations or different numerical values of sourceQuestion without copying its wording identically.';
  }

  if (input.avoidStems.length > 0) {
    userPayload['avoidRepeatingTheseExistingQuestions'] =
      input.avoidStems.slice(0, 20);
  }

  if (input.mode === 'figure_vision' && input.figureSvgContext) {
    userPayload['attachedFigureSvg'] = input.figureSvgContext;
  }

  const userJson = JSON.stringify(userPayload);

  if (input.mode === 'figure_vision' && input.figureImageDataUri) {
    const contentParts: LlmChatContentPart[] = [
      {
        type: 'text',
        text: `${userJson}\n\nInspect the attached diagram image and generate ${input.count} question(s) directly grounded in this figure.`,
      },
      {
        type: 'image_url',
        image_url: { url: input.figureImageDataUri },
      },
    ];

    return [
      { role: 'system', content: systemLines.join('\n') },
      { role: 'user', content: contentParts },
    ];
  }

  return [
    { role: 'system', content: systemLines.join('\n') },
    { role: 'user', content: userJson },
  ];
}

function formatRuleFor(
  format: QuestionFormatKind,
  language: 'en' | 'gu',
): string {
  if (format === 'mcq') {
    return '4. For MCQ format: provide EXACTLY 4 options with keys "A", "B", "C", "D". Make plausible distractors. Exactly ONE option must have "isCorrect": true, and "answer" must contain the correct option text (or key + text).';
  }

  if (format === 'true_false') {
    const tfExample = language === 'gu' ? 'સાચું / ખોટું' : 'True / False';

    return `4. For True/False format: provide EXACTLY 2 options ("A": ${tfExample.split(' / ')[0]}, "B": ${tfExample.split(' / ')[1]}) with exactly ONE option having "isCorrect": true, and set "answer" to the matching value.`;
  }

  return '4. For Subjective / Short / Long / Fill-in-Blank format: set "options" to an empty array [] and provide the complete model answer in "answer".';
}

export function parseAndNormalizeGeneratedQuestions(
  rawContent: string,
  format: QuestionFormatKind,
  expectedCount: number,
  language: 'en' | 'gu',
): GeneratedQuestionDraftContent[] {
  const slice = extractJsonSlice(rawContent);

  let parsed: unknown;

  try {
    parsed = JSON.parse(slice);
  } catch {
    throw new ServiceUnavailableException(
      'FreeLLMAPI router returned invalid JSON for generated questions.',
    );
  }

  let rawList: unknown[];

  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (
    typeof parsed === 'object' &&
    parsed !== null &&
    Array.isArray((parsed as Record<string, unknown>)['questions'])
  ) {
    rawList = (parsed as Record<string, unknown>)['questions'] as unknown[];
  } else {
    throw new ServiceUnavailableException(
      'FreeLLMAPI router response did not contain a valid "questions" array.',
    );
  }

  const normalized: GeneratedQuestionDraftContent[] = [];

  for (const rawItem of rawList.slice(0, Math.max(1, expectedCount))) {
    if (
      typeof rawItem !== 'object' ||
      rawItem === null ||
      Array.isArray(rawItem)
    ) {
      continue;
    }

    const record = rawItem as Record<string, unknown>;
    const text = stringOf(record['text']).slice(0, 5000);

    if (text === '') {
      continue;
    }

    const options = normalizeDraftOptions(
      record['options'],
      format,
      language,
      stringOf(record['answer']),
    );
    let answer = stringOf(record['answer']).slice(0, 2000);

    if (answer === '' && options.length > 0) {
      const correct = options.find((opt) => opt.isCorrect);

      answer = correct ? correct.text : (options[0]?.text ?? '');
    }

    if (answer === '' && format === 'descriptive') {
      answer = 'Refer to the model explanation.';
    }

    const explanation = stringOf(record['explanation']).slice(0, 5000);
    const rawTags = Array.isArray(record['tags']) ? record['tags'] : [];
    const tags = Array.from(
      new Set(
        rawTags
          .map((tag) =>
            typeof tag === 'string' ? tag.trim().toLowerCase() : '',
          )
          .filter((tag) => tag.length > 0 && tag.length <= 40),
      ),
    ).slice(0, 6);

    const rawPage = record['sourcePage'];
    const sourcePage =
      typeof rawPage === 'number' && Number.isFinite(rawPage) && rawPage >= 1
        ? Math.trunc(rawPage)
        : null;
    const figureSvg = sanitizeFigureSvg(
      typeof record['figureSvg'] === 'string' ? record['figureSvg'] : null,
    );

    normalized.push({
      text,
      options,
      answer,
      explanation,
      tags: tags.length > 0 ? tags : ['ai-generated'],
      figureSvg,
      sourcePage,
    });
  }

  if (normalized.length === 0) {
    throw new ServiceUnavailableException(
      'FreeLLMAPI router did not return any usable questions. Try refining the prompt.',
    );
  }

  return normalized;
}

function normalizeDraftOptions(
  rawOptions: unknown,
  format: QuestionFormatKind,
  language: 'en' | 'gu',
  fallbackAnswer: string,
): QuestionOptionRecord[] {
  if (format === 'descriptive') {
    return [];
  }

  const inputArray = Array.isArray(rawOptions) ? rawOptions : [];
  const parsed: QuestionOptionRecord[] = [];

  for (
    let index = 0;
    index < inputArray.length && parsed.length < 4;
    index += 1
  ) {
    const item = inputArray[index];

    if (typeof item !== 'object' || item === null) {
      continue;
    }

    const obj = item as Record<string, unknown>;
    const optText = stringOf(obj['text']).slice(0, 1000);
    const optSvg = sanitizeFigureSvg(
      typeof obj['figureSvg'] === 'string' ? obj['figureSvg'] : null,
    );

    if (optText === '' && !optSvg) {
      continue;
    }

    parsed.push({
      key: String.fromCharCode(65 + parsed.length),
      text: optText,
      isCorrect: obj['isCorrect'] === true,
      ...(optSvg ? { figureSvg: optSvg } : {}),
    });
  }

  if (format === 'true_false' && parsed.length < 2) {
    const positive = language === 'gu' ? 'સાચું' : 'True';
    const negative = language === 'gu' ? 'ખોટું' : 'False';
    const lowerAnswer = fallbackAnswer.toLowerCase();
    const isNegative =
      lowerAnswer.includes('false') || lowerAnswer.includes('ખોટું');

    return [
      { key: 'A', text: positive, isCorrect: !isNegative },
      { key: 'B', text: negative, isCorrect: isNegative },
    ];
  }

  if (parsed.length === 0) {
    return [];
  }

  let correctIndex = parsed.findIndex((opt) => opt.isCorrect);

  if (correctIndex < 0 && fallbackAnswer !== '') {
    const lowerAns = fallbackAnswer.trim().toLowerCase();

    correctIndex = parsed.findIndex(
      (opt) =>
        opt.key.toLowerCase() === lowerAns ||
        opt.text.toLowerCase() === lowerAns,
    );
  }

  if (correctIndex < 0) {
    correctIndex = 0;
  }

  return parsed.map((opt, index) => ({
    key: String.fromCharCode(65 + index),
    text: opt.text,
    isCorrect: index === correctIndex,
    ...(opt.figureSvg ? { figureSvg: opt.figureSvg } : {}),
  }));
}

export function normalizeStemForSimilarity(value: string): string {
  return value
    .toLowerCase()
    .replace(/\$[^$]*\$/g, ' math ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findDuplicateWarning(
  candidateText: string,
  existingStems: string[],
): string | null {
  const normalizedCandidate = normalizeStemForSimilarity(candidateText);

  if (normalizedCandidate === '') {
    return null;
  }

  const candidateTokens = new Set(
    normalizedCandidate.split(' ').filter((token) => token.length > 2),
  );

  for (const existing of existingStems) {
    const normalizedExisting = normalizeStemForSimilarity(existing);

    if (normalizedExisting === '') {
      continue;
    }

    if (normalizedCandidate === normalizedExisting) {
      return 'Exact match found in this chapter';
    }

    if (candidateTokens.size >= 4) {
      const existingTokens = new Set(
        normalizedExisting.split(' ').filter((token) => token.length > 2),
      );

      if (existingTokens.size === 0) {
        continue;
      }

      let intersection = 0;

      for (const token of candidateTokens) {
        if (existingTokens.has(token)) {
          intersection += 1;
        }
      }

      const union = new Set([...candidateTokens, ...existingTokens]).size;
      const similarity = union > 0 ? intersection / union : 0;

      if (similarity >= 0.72) {
        return 'Very similar to an existing question in this chapter';
      }
    }
  }

  return null;
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}
