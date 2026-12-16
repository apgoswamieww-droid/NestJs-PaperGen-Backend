import type {
  BlueprintChoiceMode,
  BlueprintExamCategory,
  BlueprintExamTrack,
  BlueprintLanguageMode,
  BlueprintStatus,
} from '../../schemas/blueprint.schema.js';

export type AvailabilityReadiness = 'ready' | 'tight' | 'shortage';

export interface BlueprintRuleInput {
  ruleId: string;
  order: number;
  questionTypeId: string;
  questionCount: number;
  attemptCount: number;
  marksPerQuestion: number;
  negativeMarksPerQuestion: number;
  partialMarking: boolean;
  hasInternalOr: boolean;
  chapterIds: string[];
  topicIds: string[];
  difficultyLevelId: string | null;
  bloomLevelId: string | null;
  requireBilingualPair: boolean;
  notes: string;
}

export interface BlueprintSectionInput {
  sectionKey: string;
  title: string;
  instructions: string;
  order: number;
  subjectId: string | null;
  choiceMode: BlueprintChoiceMode;
  rules: BlueprintRuleInput[];
}

export interface BlueprintRuleView extends BlueprintRuleInput {
  questionTypeName: string;
  chapterNames: string[];
  topicNames: string[];
  difficultyLevelName: string | null;
  bloomLevelName: string | null;
  effectiveMarks: number;
  requiredPoolCount: number;
}

export interface BlueprintSectionView extends BlueprintSectionInput {
  subjectName: string | null;
  totalQuestions: number;
  attemptableQuestions: number;
  effectiveMarks: number;
  rules: BlueprintRuleView[];
}

export interface MatrixBreakdownEntry {
  id: string;
  label: string;
  questionCount: number;
  attemptCount: number;
  marks: number;
  percent: number;
}

export interface BlueprintComputedMetrics {
  computedTotalMarks: number;
  marksDifference: number;
  marksBalanced: boolean;
  totalPaperQuestions: number;
  totalAttemptableQuestions: number;
  totalRequiredPoolQuestions: number;
  hasNegativeMarking: boolean;
  markingSummary: string;
  bySubject: MatrixBreakdownEntry[];
  byQuestionType: MatrixBreakdownEntry[];
  byDifficulty: MatrixBreakdownEntry[];
  byBloom: MatrixBreakdownEntry[];
  byChapter: MatrixBreakdownEntry[];
}

export interface BlueprintListItem {
  id: string;
  name: string;
  code: string;
  examCategory: BlueprintExamCategory;
  examBoardOrTrack: BlueprintExamTrack;
  examTypeId: string;
  examTypeName: string;
  mediumId: string;
  mediumName: string;
  standardId: string;
  standardName: string;
  subjectId: string;
  subjectName: string;
  multiSubject: boolean;
  languageMode: BlueprintLanguageMode;
  totalMarks: number;
  passingMarks: number | null;
  durationMinutes: number;
  sectionCount: number;
  computedTotalMarks: number;
  marksBalanced: boolean;
  totalPaperQuestions: number;
  totalAttemptableQuestions: number;
  hasNegativeMarking: boolean;
  markingSummary: string;
  status: BlueprintStatus;
  usageCount: number;
  updatedAt: string;
}

export interface BlueprintRecord extends BlueprintListItem {
  description: string;
  instructions: string[];
  sections: BlueprintSectionView[];
  targets: {
    difficulty: Array<{ label: string; targetPercent: number }>;
    bloom: Array<{ label: string; targetPercent: number }>;
  };
  metrics: BlueprintComputedMetrics;
  createdBy: string | null;
  createdByName: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
  createdAt: string;
}

export interface BlueprintSummary {
  total: number;
  active: number;
  draft: number;
  inactive: number;
  competitive: number;
  board: number;
}

export interface BlueprintsPage {
  items: BlueprintListItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: BlueprintSummary;
}

export interface RuleAvailabilityResult {
  ruleId: string;
  sectionKey: string;
  sectionTitle: string;
  effectiveSubjectId: string;
  effectiveSubjectName: string;
  questionTypeId: string;
  questionTypeName: string;
  difficultyLevelId: string | null;
  difficultyLevelName: string | null;
  bloomLevelId: string | null;
  bloomLevelName: string | null;
  chapterIds: string[];
  requiredCount: number;
  availableCount: number;
  overlapAdjustedAvailable: number;
  shortageCount: number;
  readiness: AvailabilityReadiness;
  suggestedAiChapterId: string | null;
}

export interface BlueprintAvailabilityReport {
  overallReadiness: AvailabilityReadiness;
  totalRequiredQuestions: number;
  totalAvailableMatched: number;
  totalShortage: number;
  readyRulesCount: number;
  tightRulesCount: number;
  shortageRulesCount: number;
  hasPoolOverlap: boolean;
  rules: RuleAvailabilityResult[];
}
