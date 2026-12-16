import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { QuestionLanguage } from '../../../schemas/question.schema.js';
import {
  extractJsonSlice,
  LlmRouterService,
} from '../../shared/llm-router.service.js';
import type {
  TranslationProvider,
  TranslationProviderOutput,
  TranslationProviderRequest,
} from './translation.types.js';

const LANGUAGE_LABEL: Record<QuestionLanguage, string> = {
  en: 'English',
  gu: 'Gujarati (ગુજરાતી)',
};

@Injectable()
export class FreeLlmRouterProvider implements TranslationProvider {
  readonly id = 'free_llm_router';

  constructor(private readonly llmRouter: LlmRouterService) {}

  async translateQuestion(
    input: TranslationProviderRequest,
  ): Promise<TranslationProviderOutput> {
    const completion = await this.llmRouter.chatCompletion({
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: buildSystemPrompt(
            input.sourceLanguage,
            input.targetLanguage,
          ),
        },
        {
          role: 'user',
          content: JSON.stringify({
            text: input.maskedText,
            options: input.maskedOptions.map((opt) => ({
              key: opt.key,
              text: opt.text,
            })),
            answer: input.maskedAnswer,
            explanation: input.maskedExplanation,
          }),
        },
      ],
    });

    const parsed = parseTranslatedJson(
      completion.content,
      input.maskedOptions.length,
    );

    return {
      text: parsed.text,
      options: parsed.options,
      answer: parsed.answer,
      explanation: parsed.explanation,
      provider: completion.provider,
      model: completion.model,
    };
  }
}

function buildSystemPrompt(
  source: QuestionLanguage,
  target: QuestionLanguage,
): string {
  return [
    `You are an expert NCERT / GSEB academic translator converting school exam questions from ${LANGUAGE_LABEL[source]} to ${LANGUAGE_LABEL[target]}.`,
    'Rules:',
    '1. Translate natural-language text accurately using standard academic NCERT/GSEB terminology.',
    '2. Keep every [[MATH_0]], [[MATH_1]], ... placeholder token EXACTLY untouched in spelling and bracket format.',
    '3. Keep chemical symbols, numbers, units, and option keys exact.',
    '4. Preserve the exact same number and order of options.',
    '5. Respond with ONLY valid JSON matching: {"text": string, "options": [{"key": string, "text": string}], "answer": string, "explanation": string}. Do not include markdown fences or commentary.',
  ].join('\n');
}

function parseTranslatedJson(
  raw: string,
  expectedOptions: number,
): {
  text: string;
  options: Array<{ key: string; text: string }>;
  answer: string;
  explanation: string;
} {
  const slice = extractJsonSlice(raw);

  let parsed: unknown;

  try {
    parsed = JSON.parse(slice);
  } catch {
    throw new ServiceUnavailableException(
      'FreeLLMAPI router response was not valid translation JSON.',
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new ServiceUnavailableException(
      'FreeLLMAPI router response structure was invalid.',
    );
  }

  const record = parsed as Record<string, unknown>;
  const text = typeof record['text'] === 'string' ? record['text'].trim() : '';

  if (text === '') {
    throw new ServiceUnavailableException(
      'FreeLLMAPI router did not return translated question text.',
    );
  }

  const rawOptions = Array.isArray(record['options']) ? record['options'] : [];
  const options = rawOptions.slice(0, expectedOptions).map((item, index) => {
    const obj =
      typeof item === 'object' && item !== null
        ? (item as Record<string, unknown>)
        : {};

    return {
      key:
        typeof obj['key'] === 'string'
          ? obj['key']
          : String.fromCharCode(65 + index),
      text: typeof obj['text'] === 'string' ? obj['text'].trim() : '',
    };
  });

  return {
    text,
    options,
    answer: typeof record['answer'] === 'string' ? record['answer'].trim() : '',
    explanation:
      typeof record['explanation'] === 'string'
        ? record['explanation'].trim()
        : '',
  };
}
