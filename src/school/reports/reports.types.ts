import type { ChapterReferenceType } from '../../schemas/chapter.schema.js';
import type { QuestionLanguage } from '../../schemas/question.schema.js';

export interface ReportSchoolInfo {
  name: string;
  city: string;
  generatedAt: string;
}

export interface ReportAppliedFilters {
  mediumId: string | null;
  mediumName: string | null;
  standardId: string | null;
  standardName: string | null;
  subjectId: string | null;
  subjectName: string | null;
  chapterId: string | null;
  chapterName: string | null;
  language: QuestionLanguage | null;
  includeEmpty: boolean;
}

export interface QuestionBankSummary {
  total: number;
  active: number;
  inactive: number;
  deleted: number;
  englishCount: number;
  gujaratiCount: number;
  manualCount: number;
  aiGeneratedCount: number;
  mediumCount: number;
  standardCount: number;
  subjectCount: number;
  chapterCount: number;
  emptyChapterCount: number;
  topicCount: number;
}

export interface MediumQuestionStat {
  mediumId: string;
  mediumName: string;
  total: number;
  active: number;
  inactive: number;
  englishCount: number;
  gujaratiCount: number;
  sharePct: number;
}

export interface StandardQuestionStat {
  standardId: string;
  standardName: string;
  mediumId: string;
  mediumName: string;
  order: number;
  total: number;
  active: number;
  inactive: number;
  sharePct: number;
}

export interface SubjectQuestionStat {
  subjectId: string;
  subjectName: string;
  standardId: string;
  standardName: string;
  mediumId: string;
  mediumName: string;
  order: number;
  total: number;
  active: number;
  inactive: number;
  chapterCount: number;
  emptyChapterCount: number;
  sharePct: number;
}

export interface ChapterQuestionStat {
  chapterId: string;
  chapterName: string;
  referenceType: ChapterReferenceType;
  subjectId: string;
  subjectName: string;
  standardId: string;
  standardName: string;
  mediumId: string;
  mediumName: string;
  order: number;
  total: number;
  active: number;
  inactive: number;
  unassignedTopicCount: number;
  sharePct: number;
}

export interface TopicQuestionStat {
  topicId: string | null;
  topicName: string;
  chapterId: string;
  chapterName: string;
  subjectId: string;
  subjectName: string;
  standardId: string;
  standardName: string;
  mediumId: string;
  mediumName: string;
  order: number;
  isUnassigned: boolean;
  total: number;
  active: number;
  inactive: number;
  sharePct: number;
}

export interface QuestionBankReportResponse {
  school: ReportSchoolInfo;
  filters: ReportAppliedFilters;
  summary: QuestionBankSummary;
  byMedium: MediumQuestionStat[];
  byStandard: StandardQuestionStat[];
  bySubject: SubjectQuestionStat[];
  byChapter: ChapterQuestionStat[];
  byTopic: TopicQuestionStat[];
}
