import type {
  QuestionGenerationSource,
  QuestionLanguage,
  QuestionStatus,
  TranslationStatus,
} from '../../schemas/question.schema.js';

export interface QuestionOptionRecord {
  key: string;
  text: string;
  isCorrect: boolean;
  figureUrl?: string | null;
  figureSvg?: string | null;
}

export interface LinkedTranslationSummary {
  id: string;
  language: QuestionLanguage;
  mediumId: string;
  mediumName: string;
  chapterName: string;
  status: QuestionStatus;
  translationStatus: TranslationStatus;
}

export interface QuestionListItem {
  id: string;
  text: string;
  status: QuestionStatus;
  language: QuestionLanguage;
  translationGroupId: string | null;
  translatedFromId: string | null;
  translationStatus: TranslationStatus;
  generationSource: QuestionGenerationSource;
  linkedTranslations: LinkedTranslationSummary[];
  chapterId: string;
  chapterName: string;
  subjectId: string;
  subjectName: string;
  standardId: string;
  standardName: string;
  mediumId: string;
  mediumName: string;
  topicId: string | null;
  topicName: string | null;
  questionTypeId: string;
  questionTypeName: string;
  difficultyLevelId: string;
  difficultyLevelName: string;
  bloomLevelId: string | null;
  bloomLevelName: string | null;
  optionCount: number;
  hasAnswer: boolean;
  hasFigure: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface QuestionRecord extends QuestionListItem {
  options: QuestionOptionRecord[];
  answer: string;
  explanation: string;
  source: string;
  tags: string[];
  figureUrl: string | null;
  figureSvg: string | null;
  aiBatchId: string | null;
  createdBy: string | null;
  createdByName: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
}

export interface QuestionsSummary {
  total: number;
  active: number;
  inactive: number;
  deleted: number;
}

export interface QuestionsPage {
  items: QuestionListItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: QuestionsSummary;
}

export interface CrossMediumTargetMapping {
  targetLanguage: QuestionLanguage;
  mediumId: string | null;
  mediumName: string | null;
  standardId: string | null;
  standardName: string | null;
  subjectId: string | null;
  subjectName: string | null;
  chapterId: string | null;
  chapterName: string | null;
  topicId: string | null;
  topicName: string | null;
  matchedBy: 'equivalenceKey' | 'order' | 'none';
}

export interface TranslateQuestionDraftResult {
  text: string;
  options: QuestionOptionRecord[];
  answer: string;
  explanation: string;
  provider: string;
  model: string;
  targetMapping: CrossMediumTargetMapping;
}

export interface BilingualQuestionResult {
  primary: QuestionRecord;
  secondary: QuestionRecord;
  translationGroupId: string;
}

export interface BulkTranslateQuestionsResult {
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  createdIds: string[];
  errors: Array<{ id: string; message: string }>;
}
