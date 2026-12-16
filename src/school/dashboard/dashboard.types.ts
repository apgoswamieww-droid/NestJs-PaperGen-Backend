import type { PaperStatus } from '../../schemas/generated-paper.schema.js';

export interface DashboardRecentPaperItem {
  id: string;
  title: string;
  paperCode: string;
  standardName: string;
  subjectName: string;
  status: PaperStatus;
  totalMarks: number;
  createdAt: string;
}

export interface SchoolDashboardSummary {
  papers: {
    total: number;
    draft: number;
    finalized: number;
    thisMonth: number;
  };
  questions: {
    total: number;
    active: number;
    inactive: number;
    thisWeek: number;
  };
  blueprints: {
    total: number;
    active: number;
    draft: number;
    recentlyUpdated: number;
  };
  classes: {
    standardsTotal: number;
    standardsActive: number;
    subjectsTotal: number;
    subjectsActive: number;
  };
  recentPapers: DashboardRecentPaperItem[];
}
