import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { Blueprint } from '../../schemas/blueprint.schema.js';
import {
  GeneratedPaper,
  type PaperStatus,
} from '../../schemas/generated-paper.schema.js';
import { Question } from '../../schemas/question.schema.js';
import { Standard } from '../../schemas/standard.schema.js';
import { Subject } from '../../schemas/subject.schema.js';
import type { SchoolDashboardSummary } from './dashboard.types.js';

interface RecentPaperLean {
  _id: Types.ObjectId;
  title: string;
  paperCode: string;
  standardName: string;
  subjectName: string;
  status: PaperStatus;
  totalMarks: number;
  createdAt?: Date;
}

const RECENT_PAPERS_LIMIT = 5;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MONTH_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class DashboardService {
  constructor(
    @InjectModel(GeneratedPaper.name)
    private readonly paperModel: Model<GeneratedPaper>,
    @InjectModel(Question.name)
    private readonly questionModel: Model<Question>,
    @InjectModel(Blueprint.name)
    private readonly blueprintModel: Model<Blueprint>,
    @InjectModel(Standard.name)
    private readonly standardModel: Model<Standard>,
    @InjectModel(Subject.name)
    private readonly subjectModel: Model<Subject>,
  ) {}

  async getSummary(auth: AuthIdentity): Promise<SchoolDashboardSummary> {
    if (!auth.tenantId || !Types.ObjectId.isValid(auth.tenantId)) {
      throw new UnauthorizedException('School context is required.');
    }

    const tenantId = new Types.ObjectId(auth.tenantId);
    const baseFilter = { tenantId, deletedAt: null };
    const now = new Date();
    const startOfMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const sevenDaysAgo = new Date(now.getTime() - WEEK_MS);
    const thirtyDaysAgo = new Date(now.getTime() - MONTH_WINDOW_MS);

    const [
      papersTotal,
      papersDraft,
      papersFinalized,
      papersThisMonth,
      questionsTotal,
      questionsActive,
      questionsThisWeek,
      blueprintsTotal,
      blueprintsActive,
      blueprintsDraft,
      blueprintsRecentlyUpdated,
      standardsTotal,
      standardsActive,
      subjectsTotal,
      subjectsActive,
      recentPaperDocs,
    ] = await Promise.all([
      this.paperModel.countDocuments(baseFilter).exec(),
      this.paperModel.countDocuments({ ...baseFilter, status: 'draft' }).exec(),
      this.paperModel
        .countDocuments({ ...baseFilter, status: 'finalized' })
        .exec(),
      this.paperModel
        .countDocuments({ ...baseFilter, createdAt: { $gte: startOfMonth } })
        .exec(),
      this.questionModel.countDocuments(baseFilter).exec(),
      this.questionModel
        .countDocuments({ ...baseFilter, status: 'active' })
        .exec(),
      this.questionModel
        .countDocuments({ ...baseFilter, createdAt: { $gte: sevenDaysAgo } })
        .exec(),
      this.blueprintModel.countDocuments(baseFilter).exec(),
      this.blueprintModel
        .countDocuments({ ...baseFilter, status: 'active' })
        .exec(),
      this.blueprintModel
        .countDocuments({ ...baseFilter, status: 'draft' })
        .exec(),
      this.blueprintModel
        .countDocuments({ ...baseFilter, updatedAt: { $gte: thirtyDaysAgo } })
        .exec(),
      this.standardModel.countDocuments(baseFilter).exec(),
      this.standardModel
        .countDocuments({ ...baseFilter, status: 'active' })
        .exec(),
      this.subjectModel.countDocuments(baseFilter).exec(),
      this.subjectModel
        .countDocuments({ ...baseFilter, status: 'active' })
        .exec(),
      this.paperModel
        .find(baseFilter)
        .sort({ createdAt: -1 })
        .limit(RECENT_PAPERS_LIMIT)
        .select(
          'title paperCode standardName subjectName status totalMarks createdAt',
        )
        .lean<RecentPaperLean[]>()
        .exec(),
    ]);

    return {
      papers: {
        total: papersTotal,
        draft: papersDraft,
        finalized: papersFinalized,
        thisMonth: papersThisMonth,
      },
      questions: {
        total: questionsTotal,
        active: questionsActive,
        inactive: Math.max(0, questionsTotal - questionsActive),
        thisWeek: questionsThisWeek,
      },
      blueprints: {
        total: blueprintsTotal,
        active: blueprintsActive,
        draft: blueprintsDraft,
        recentlyUpdated: blueprintsRecentlyUpdated,
      },
      classes: {
        standardsTotal,
        standardsActive,
        subjectsTotal,
        subjectsActive,
      },
      recentPapers: recentPaperDocs.map((doc) => ({
        id: doc._id.toString(),
        title: doc.title,
        paperCode: doc.paperCode,
        standardName: doc.standardName,
        subjectName: doc.subjectName,
        status: doc.status,
        totalMarks: doc.totalMarks,
        createdAt:
          doc.createdAt instanceof Date
            ? doc.createdAt.toISOString()
            : now.toISOString(),
      })),
    };
  }
}
