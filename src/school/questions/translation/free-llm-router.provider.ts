import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { QuestionLanguage } from '../../../schemas/question.schema.js';
import type {
  TranslationProvider,
  TranslationProviderOutput,
  TranslationProviderRequest,
} from './translation.types.js';

interface ChatCompletionsResponse {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

const LANGUAGE_LABEL: Record<QuestionLanguage, string> = {
  en: 'English',
  gu: 'Gujarati (ગુજરાતી)',
};

@Injectable()
export class FreeLlmRouterProvider implements TranslationProvider {
  readonly id = 'free_llm_router';

  constructor(private readonly configService: ConfigService) {}

  async translateQuestion(
    input: TranslationProviderRequest,
  ): Promise<TranslationProviderOutput> {
    const provider =
      this.configService.get<string>('translation.provider') ??
      'free_llm_router';

    if (provider === 'none') {
      throw new ServiceUnavailableException(
        'Automatic translation is disabled. Please enter the second language manually.',
      );
    }

    const baseUrl =
      this.configService.get<string>('translation.baseUrl') ??
      'http://localhost:3001/v1';
    const apiKey = this.configService.get<string>('translation.apiKey') ?? '';
    const model = this.configService.get<string>('translation.model') ?? 'auto';
    const timeoutMs =
      this.configService.get<number>('translation.timeoutMs') ?? 45_000;

    const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (apiKey !== '') {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const payload = {
      model,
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
    };

    let response: Response;

    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error: unknown) {
      const reason =
        error instanceof Error ? error.message : 'connection failed';

      throw new ServiceUnavailableException(
        `FreeLLMAPI local router could not be reached (${reason}). Verify it is running at ${baseUrl}.`,
      );
    }

    if (!response.ok) {
      throw new ServiceUnavailableException(
        `FreeLLMAPI router returned status ${response.status}. Check LLM_ROUTER_API_KEY and model configuration.`,
      );
    }

    const data = (await response.json()) as ChatCompletionsResponse;
    const rawContent = data.choices?.[0]?.message?.content;

    if (typeof rawContent !== 'string' || rawContent.trim() === '') {
      throw new ServiceUnavailableException(
        'FreeLLMAPI router returned an empty translation response.',
      );
    }

    const parsed = parseTranslatedJson(rawContent, input.maskedOptions.length);

    return {
      text: parsed.text,
      options: parsed.options,
      answer: parsed.answer,
      explanation: parsed.explanation,
      provider: this.id,
      model: data.model?.trim() || model,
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
  const cleaned = stripCodeFence(raw);
  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  const slice =
    jsonStart >= 0 && jsonEnd > jsonStart
      ? cleaned.slice(jsonStart, jsonEnd + 1)
      : cleaned;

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

function stripCodeFence(value: string): string {
  const trimmed = value.trim();

  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .trim();
  }

  return trimmed;
}
