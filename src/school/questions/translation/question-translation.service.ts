import { Inject, Injectable } from '@nestjs/common';
import { maskMathSegments, restoreMathSegments } from './math-placeholder.js';
import {
  TRANSLATION_PROVIDER,
  type MaskedOptionInput,
  type QuestionTranslationInput,
  type QuestionTranslationOutput,
  type TranslationProvider,
} from './translation.types.js';

@Injectable()
export class QuestionTranslationService {
  constructor(
    @Inject(TRANSLATION_PROVIDER)
    private readonly provider: TranslationProvider,
  ) {}

  async translateQuestion(
    input: QuestionTranslationInput,
  ): Promise<QuestionTranslationOutput> {
    if (input.sourceLanguage === input.targetLanguage) {
      return {
        text: input.text,
        options: input.options.map((opt) => ({ ...opt })),
        answer: input.answer,
        explanation: input.explanation,
        provider: 'identity',
        model: 'none',
      };
    }

    const tokens: string[] = [];
    const maskedText = maskMathSegments(input.text, tokens).masked;
    const maskedOptions: MaskedOptionInput[] = input.options.map((opt) => ({
      key: opt.key,
      text: maskMathSegments(opt.text, tokens).masked,
      isCorrect: opt.isCorrect,
    }));
    const maskedAnswer = maskMathSegments(input.answer, tokens).masked;
    const maskedExplanation = maskMathSegments(
      input.explanation,
      tokens,
    ).masked;

    const result = await this.provider.translateQuestion({
      sourceLanguage: input.sourceLanguage,
      targetLanguage: input.targetLanguage,
      maskedText,
      maskedOptions,
      maskedAnswer,
      maskedExplanation,
    });

    const restoredOptions: MaskedOptionInput[] = input.options.map(
      (sourceOption, index) => {
        const translatedOption = result.options[index];
        const translatedText = translatedOption?.text
          ? restoreMathSegments(translatedOption.text, tokens).trim()
          : sourceOption.text;

        return {
          key: sourceOption.key,
          text: translatedText !== '' ? translatedText : sourceOption.text,
          isCorrect: sourceOption.isCorrect,
        };
      },
    );

    return {
      text: restoreMathSegments(result.text, tokens).trim(),
      options: restoredOptions,
      answer: restoreMathSegments(result.answer, tokens).trim(),
      explanation: restoreMathSegments(result.explanation, tokens).trim(),
      provider: result.provider,
      model: result.model,
    };
  }
}
