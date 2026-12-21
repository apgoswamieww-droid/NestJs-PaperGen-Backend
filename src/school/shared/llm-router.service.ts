import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type LlmChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface LlmChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | LlmChatContentPart[];
}

export interface LlmChatCompletionRequest {
  messages: LlmChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface LlmChatCompletionResult {
  content: string;
  provider: string;
  model: string;
}

interface ChatCompletionsResponse {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

export const LLM_ROUTER = Symbol('LLM_ROUTER');

export interface LlmHealthStatus {
  online: boolean;
  provider: string;
  baseUrl: string;
  reason: string | null;
}

@Injectable()
export class LlmRouterService {
  readonly id = 'free_llm_router';

  constructor(private readonly configService: ConfigService) {}

  async checkHealth(): Promise<LlmHealthStatus> {
    const provider =
      this.configService.get<string>('translation.provider') ??
      'free_llm_router';
    const baseUrl = (
      this.configService.get<string>('translation.baseUrl') ??
      'http://localhost:3001/v1'
    ).replace(/\/+$/, '');

    if (provider === 'none') {
      return {
        online: false,
        provider,
        baseUrl,
        reason: 'FreeLLMAPI router is disabled (TRANSLATION_PROVIDER=none).',
      };
    }

    const apiKey = this.configService.get<string>('translation.apiKey') ?? '';
    const headers: Record<string, string> = {};
    if (apiKey !== '') {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    try {
      const response = await fetch(`${baseUrl}/models`, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(5_000),
      });

      if (response.ok || response.status === 404) {
        return { online: true, provider, baseUrl, reason: null };
      }

      return {
        online: false,
        provider,
        baseUrl,
        reason: `AI router responded with HTTP ${response.status}.`,
      };
    } catch (error: unknown) {
      const reason =
        error instanceof Error ? error.message : 'connection failed';
      return {
        online: false,
        provider,
        baseUrl,
        reason: `AI router unreachable (${reason}).`,
      };
    }
  }

  async chatCompletion(
    request: LlmChatCompletionRequest,
  ): Promise<LlmChatCompletionResult> {
    const provider =
      this.configService.get<string>('translation.provider') ??
      'free_llm_router';

    if (provider === 'none') {
      throw new ServiceUnavailableException(
        'FreeLLMAPI router is disabled (TRANSLATION_PROVIDER=none).',
      );
    }

    const baseUrl =
      this.configService.get<string>('translation.baseUrl') ??
      'http://localhost:3001/v1';
    const apiKey = this.configService.get<string>('translation.apiKey') ?? '';
    const model = this.configService.get<string>('translation.model') ?? 'auto';
    const defaultTimeout =
      this.configService.get<number>('translation.timeoutMs') ?? 45_000;
    const timeoutMs = request.timeoutMs ?? defaultTimeout;

    const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (apiKey !== '') {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const payload: Record<string, unknown> = {
      model,
      temperature: request.temperature ?? 0.2,
      messages: request.messages,
    };

    if (request.maxTokens !== undefined) {
      payload['max_tokens'] = request.maxTokens;
    }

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
        'FreeLLMAPI router returned an empty response.',
      );
    }

    return {
      content: rawContent,
      provider: this.id,
      model: data.model?.trim() || model,
    };
  }
}

export function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim();

  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }

  return trimmed;
}

export function extractJsonSlice(raw: string): string {
  const cleaned = stripMarkdownCodeFence(raw);
  const firstObject = cleaned.indexOf('{');
  const firstArray = cleaned.indexOf('[');
  const lastObject = cleaned.lastIndexOf('}');
  const lastArray = cleaned.lastIndexOf(']');

  if (
    firstObject >= 0 &&
    (firstArray < 0 || firstObject < firstArray) &&
    lastObject > firstObject
  ) {
    return cleaned.slice(firstObject, lastObject + 1);
  }

  if (firstArray >= 0 && lastArray > firstArray) {
    return cleaned.slice(firstArray, lastArray + 1);
  }

  return cleaned;
}
