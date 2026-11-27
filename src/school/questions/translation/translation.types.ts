import type { QuestionLanguage } from '../../../schemas/question.schema.js';
import type { CrossMediumTargetMapping } from '../questions.types.js';

export interface MaskedOptionInput {
  key: string;
  text: string;
  isCorrect: boolean;
}

export interface TranslationProviderRequest {
  sourceLanguage: QuestionLanguage;
  targetLanguage: QuestionLanguage;
  maskedText: string;
  maskedOptions: MaskedOptionInput[];
  maskedAnswer: string;
  maskedExplanation: string;
}

export interface TranslationProviderOutput {
  text: string;
  options: Array<{ key: string; text: string }>;
  answer: string;
  explanation: string;
  provider: string;
  model: string;
}

export const TRANSLATION_PROVIDER = Symbol('TRANSLATION_PROVIDER');

export interface TranslationProvider {
  readonly id: string;
  translateQuestion(
    input: TranslationProviderRequest,
  ): Promise<TranslationProviderOutput>;
}

export interface QuestionTranslationInput {
  sourceLanguage: QuestionLanguage;
  targetLanguage: QuestionLanguage;
  text: string;
  options: MaskedOptionInput[];
  answer: string;
  explanation: string;
}

export interface QuestionTranslationOutput {
  text: string;
  options: MaskedOptionInput[];
  answer: string;
  explanation: string;
  provider: string;
  model: string;
}

export interface TranslateQuestionWithMappingOutput extends QuestionTranslationOutput {
  targetMapping: CrossMediumTargetMapping;
}
