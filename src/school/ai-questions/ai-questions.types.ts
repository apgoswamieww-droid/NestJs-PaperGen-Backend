import type {
  AiDraftItemStatus,
  AiGenerationMode,
} from '../../schemas/ai-generation-batch.schema.js';
import type {
  QuestionLanguage,
  QuestionStatus,
} from '../../schemas/question.schema.js';
import type {
  QuestionOptionRecord,
  QuestionRecord,
} from '../questions/questions.types.js';

export type QuestionFormatKind = 'mcq' | 'true_false' | 'descriptive';

export interface GeneratedQuestionDraftContent {
  text: string;
  options: QuestionOptionRecord[];
  answer: string;
  explanation: string;
  tags: string[];
  figureUrl?: string | null;
  figureSvg?: string | null;
  sourcePage?: number | null;
}

export interface RagExcerptPromptItem {
  pageNumber: number;
  heading: string;
  content: string;
}

export interface QuestionGeneratorRequest {
  mode: AiGenerationMode;
  language: QuestionLanguage;
  mediumName: string;
  standardName: string;
  subjectName: string;
  chapterName: string;
  topicName: string | null;
  questionTypeName: string;
  format: QuestionFormatKind;
  difficultyName: string;
  bloomName: string | null;
  count: number;
  customPrompt: string;
  contextText: string;
  sourceQuestion: {
    text: string;
    options: QuestionOptionRecord[];
    answer: string;
    explanation: string;
  } | null;
  ragExcerpts?: RagExcerptPromptItem[];
  avoidStems: string[];
  includeDiagrams?: boolean;
  figureUrl?: string | null;
  figureImageDataUri?: string | null;
  figureSvgContext?: string | null;
}

export interface QuestionGeneratorResult {
  questions: GeneratedQuestionDraftContent[];
  provider: string;
  model: string;
}

export const QUESTION_GENERATOR_PROVIDER = Symbol(
  'QUESTION_GENERATOR_PROVIDER',
);

export interface QuestionGeneratorProvider {
  readonly id: string;
  generateQuestions(
    input: QuestionGeneratorRequest,
  ): Promise<QuestionGeneratorResult>;
}

export interface AiDraftTranslationView {
  text: string;
  options: QuestionOptionRecord[];
  answer: string;
  explanation: string;
  provider: string;
  model: string;
  figureUrl?: string | null;
  figureSvg?: string | null;
}

export interface AiGeneratedDraftItemView {
  draftId: string;
  text: string;
  options: QuestionOptionRecord[];
  answer: string;
  explanation: string;
  tags: string[];
  figureUrl: string | null;
  figureSvg: string | null;
  duplicateWarning: string | null;
  sourcePage: number | null;
  sourceExcerpt: string;
  translated: AiDraftTranslationView | null;
  status: AiDraftItemStatus;
  savedQuestionId: string | null;
  savedSecondaryQuestionId: string | null;
}

export interface AiGenerationBatchSummary {
  id: string;
  title: string;
  mode: AiGenerationMode;
  language: QuestionLanguage;
  includeBilingual: boolean;
  chapterId: string;
  chapterName: string;
  subjectName: string;
  standardName: string;
  mediumName: string;
  topicId: string | null;
  topicName: string | null;
  questionTypeId: string;
  questionTypeName: string;
  difficultyLevelId: string;
  difficultyLevelName: string;
  bloomLevelId: string | null;
  bloomLevelName: string | null;
  count: number;
  generatedCount: number;
  savedCount: number;
  provider: string;
  model: string;
  durationMs: number;
  createdAt: string;
}

export interface AiGenerationBatchRecord extends AiGenerationBatchSummary {
  topicId: string | null;
  targetChapterId: string | null;
  targetChapterName: string | null;
  targetTopicId: string | null;
  targetTopicName: string | null;
  customPrompt: string;
  contextText: string;
  sourceQuestionId: string | null;
  textbookId: string | null;
  ragChapterOrder: number | null;
  ragPageStart: number | null;
  ragPageEnd: number | null;
  ragQuery: string;
  includeDiagrams: boolean;
  figureUrl: string | null;
  items: AiGeneratedDraftItemView[];
}

export interface AiGenerationBatchesPage {
  items: AiGenerationBatchSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SaveAiBatchResult {
  savedCount: number;
  defaultStatus: QuestionStatus;
  savedQuestions: QuestionRecord[];
  batch: AiGenerationBatchRecord;
}

export interface QuestionCountBucket {
  mediumId: string;
  standardId: string;
  subjectId: string;
  chapterId: string;
  topicId: string | null;
  questionTypeId: string;
  difficultyLevelId: string;
  bloomLevelId: string | null;
  count: number;
}

export interface AiQuestionCountsResponse {
  total: number;
  byMedium: Record<string, number>;
  byStandard: Record<string, number>;
  bySubject: Record<string, number>;
  byChapter: Record<string, number>;
  byTopic: Record<string, number>;
  byQuestionType: Record<string, number>;
  byDifficulty: Record<string, number>;
  byBloom: Record<string, number>;
  buckets: QuestionCountBucket[];
}
