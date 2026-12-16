import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LlmRouterService } from '../../shared/llm-router.service.js';
import type {
  QuestionGeneratorProvider,
  QuestionGeneratorRequest,
  QuestionGeneratorResult,
} from '../ai-questions.types.js';
import {
  buildGenerationMessages,
  parseAndNormalizeGeneratedQuestions,
} from './question-prompt.builder.js';

@Injectable()
export class FreeLlmGeneratorProvider implements QuestionGeneratorProvider {
  readonly id = 'free_llm_router';

  constructor(
    private readonly llmRouter: LlmRouterService,
    private readonly configService: ConfigService,
  ) {}

  async generateQuestions(
    input: QuestionGeneratorRequest,
  ): Promise<QuestionGeneratorResult> {
    const timeoutMs =
      this.configService.get<number>('translation.generationTimeoutMs') ??
      90_000;
    const messages = buildGenerationMessages(input);

    let lastError: unknown;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const completion = await this.llmRouter.chatCompletion({
        messages,
        temperature: attempt === 0 ? 0.55 : 0.25,
        timeoutMs,
      });

      try {
        const questions = parseAndNormalizeGeneratedQuestions(
          completion.content,
          input.format,
          input.count,
          input.language,
        );

        return {
          questions,
          provider: completion.provider,
          model: completion.model,
        };
      } catch (error: unknown) {
        lastError = error;

        if (!(error instanceof ServiceUnavailableException) || attempt === 1) {
          throw error;
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new ServiceUnavailableException(
          'FreeLLMAPI router could not generate valid questions.',
        );
  }
}
