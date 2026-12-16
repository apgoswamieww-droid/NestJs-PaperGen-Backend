import type {
  AutoMcqRunStatus,
  AutoMcqTrigger,
} from '../../schemas/auto-mcq-run-log.schema.js';
import type { QuestionStatus } from '../../schemas/question.schema.js';
import type { LlmHealthStatus } from '../shared/llm-router.service.js';

export interface WeightEntryRecord {
  id: string;
  weight: number;
}

export interface AutoMcqConfigRecord {
  id: string;
  enabled: boolean;
  questionsPerRun: number;
  intervalMinutes: number;
  dailyCap: number;
  defaultStatus: QuestionStatus;
  mediumIds: string[];
  standardIds: string[];
  subjectIds: string[];
  difficultyWeights: WeightEntryRecord[];
  bloomWeights: WeightEntryRecord[];
  customInstructions: string;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  nextEligibleAt: string | null;
  cursorIndex: number;
}

export interface AutoMcqStatusResponse {
  config: AutoMcqConfigRecord;
  schedulerEnabledInEnv: boolean;
  aiHealth: LlmHealthStatus;
  readyTextbooksCount: number;
  matchedChaptersCount: number;
  todaySavedCount: number;
}

export interface AutoMcqRunBreakdownRecord {
  textbookId: string;
  textbookTitle: string;
  mediumName: string;
  standardName: string;
  subjectName: string;
  chapterId: string;
  chapterName: string;
  topicId: string | null;
  topicName: string | null;
  difficultyName: string;
  bloomName: string | null;
  requested: number;
  saved: number;
  skippedDuplicates: number;
  savedQuestionIds: string[];
  error: string;
}

export interface AutoMcqRunLogRecord {
  id: string;
  startedAt: string;
  finishedAt: string;
  trigger: AutoMcqTrigger;
  status: AutoMcqRunStatus;
  aiProvider: string;
  aiModel: string;
  requestedCount: number;
  generatedCount: number;
  duplicateSkippedCount: number;
  savedCount: number;
  itemsBreakdown: AutoMcqRunBreakdownRecord[];
  errorMessage: string;
}

export interface AutoMcqRunsPage {
  items: AutoMcqRunLogRecord[];
  total: number;
  page: number;
  pageSize: number;
}
