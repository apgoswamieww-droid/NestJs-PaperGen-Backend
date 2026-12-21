import type {
  BlueprintChoiceMode,
  BlueprintExamCategory,
  BlueprintExamTrack,
  BlueprintLanguageMode,
} from '../../schemas/blueprint.schema.js';
import type {
  BilingualLayout,
  OptionLayout,
  PaperLayout,
  PaperStatus,
} from '../../schemas/generated-paper.schema.js';
import type { QuestionLanguage } from '../../schemas/question.schema.js';

export interface PaperOptionSnapshotView {
  key: string;
  text: string;
  isCorrect: boolean;
  figureUrl?: string | null;
  figureSvg?: string | null;
}

export interface PaperSecondaryQuestionView {
  questionId: string;
  language: QuestionLanguage;
  text: string;
  options: PaperOptionSnapshotView[];
  answer: string;
  explanation: string;
  figureUrl?: string | null;
  figureSvg?: string | null;
}

export interface PaperOrAlternativeView {
  questionId: string;
  secondaryQuestionId: string | null;
  chapterName: string;
  language: QuestionLanguage;
  text: string;
  options: PaperOptionSnapshotView[];
  answer: string;
  explanation: string;
  figureUrl?: string | null;
  figureSvg?: string | null;
  secondary: PaperSecondaryQuestionView | null;
}

export interface PaperOptionsCustomLayoutView {
  columns: number;
  columnGap: number;
  rowGap: number;
}

export interface PaperQuestionItemView {
  slotId: string;
  questionNumber: number;
  ruleId: string;
  questionId: string;
  secondaryQuestionId: string | null;
  questionTypeName: string;
  chapterName: string;
  difficultyName: string;
  bloomName: string;
  marks: number;
  negativeMarks: number;
  partialMarking: boolean;
  language: QuestionLanguage;
  text: string;
  options: PaperOptionSnapshotView[];
  answer: string;
  explanation: string;
  figureUrl?: string | null;
  figureSvg?: string | null;
  secondary: PaperSecondaryQuestionView | null;
  orAlternative: PaperOrAlternativeView | null;
  optionsLayout?: OptionLayout;
  optionsCustomLayout?: PaperOptionsCustomLayoutView | null;
}

export interface PaperSectionSnapshotView {
  sectionKey: string;
  title: string;
  instructions: string;
  order: number;
  subjectName: string;
  choiceMode: BlueprintChoiceMode;
  items: PaperQuestionItemView[];
}

export interface PaperSetVariantView {
  setCode: string;
  slotOrder: string[];
  optionOrders: Record<string, string[]>;
}

export interface PaperHeaderConfigView {
  schoolName: string;
  subtitle: string;
  showLogo: boolean;
  watermarkText: string;
  showExamDate: boolean;
  showStudentMetaBox: boolean;
}

export interface PaperSchoolBranding {
  name: string;
  logo: string;
  brandColor: string;
  address: string;
  phone: string;
  email: string;
}

export interface PaperListItem {
  id: string;
  blueprintId: string;
  title: string;
  paperCode: string;
  examDate: string | null;
  batchOrShift: string;
  examCategory: BlueprintExamCategory;
  examBoardOrTrack: BlueprintExamTrack;
  examTypeName: string;
  mediumName: string;
  standardName: string;
  subjectName: string;
  languageMode: BlueprintLanguageMode;
  paperLayout: PaperLayout;
  totalMarks: number;
  durationMinutes: number;
  totalQuestions: number;
  setCount: number;
  status: PaperStatus;
  finalizedAt: string | null;
  createdAt: string;
}

export interface GeneratedPaperRecord extends PaperListItem {
  examTypeId: string;
  mediumId: string;
  standardId: string;
  subjectId: string;
  bilingualLayout: BilingualLayout;
  passingMarks: number | null;
  headerConfig: PaperHeaderConfigView;
  schoolBranding: PaperSchoolBranding;
  instructions: string[];
  sections: PaperSectionSnapshotView[];
  sets: PaperSetVariantView[];
  assemblyWarnings: string[];
  createdBy: string | null;
  createdByName: string | null;
}

export interface PapersSummary {
  total: number;
  draft: number;
  finalized: number;
  competitive: number;
  board: number;
}

export interface PapersPage {
  items: PaperListItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: PapersSummary;
}

export interface SwapCandidateItem {
  questionId: string;
  text: string;
  chapterName: string;
  difficultyName: string;
  bloomName: string;
  language: QuestionLanguage;
  hasBilingualPair: boolean;
  usedInRecentPapers: boolean;
}
