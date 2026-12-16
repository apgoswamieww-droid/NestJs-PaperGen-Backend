import { UnauthorizedException } from '@nestjs/common';
import { Types, type Model } from 'mongoose';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { Blueprint } from '../../schemas/blueprint.schema.js';
import { GeneratedPaper } from '../../schemas/generated-paper.schema.js';
import { Question } from '../../schemas/question.schema.js';
import { Standard } from '../../schemas/standard.schema.js';
import { Subject } from '../../schemas/subject.schema.js';
import { DashboardService } from './dashboard.service.js';

function createCountModelMock(counts: number[]) {
  let index = 0;
  return {
    countDocuments: vi.fn(() => ({
      exec: vi.fn().mockResolvedValue(counts[index++] ?? 0),
    })),
  };
}

describe('DashboardService', () => {
  it('throws UnauthorizedException when tenant context is missing', async () => {
    const emptyModel = createCountModelMock([]);
    const service = new DashboardService(
      { ...emptyModel, find: vi.fn() } as unknown as Model<GeneratedPaper>,
      emptyModel as unknown as Model<Question>,
      emptyModel as unknown as Model<Blueprint>,
      emptyModel as unknown as Model<Standard>,
      emptyModel as unknown as Model<Subject>,
    );

    const auth: AuthIdentity = { id: 'u1', role: 'teacher' };

    await expect(service.getSummary(auth)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('aggregates live counts and recent papers scoped to the school', async () => {
    const tenantId = new Types.ObjectId().toHexString();
    const paperId = new Types.ObjectId();
    const createdAt = new Date('2026-12-09T10:00:00.000Z');

    const leanMock = {
      exec: vi.fn().mockResolvedValue([
        {
          _id: paperId,
          title: 'JEE Main Full Mock Test 1',
          paperCode: 'PAPER-001',
          standardName: 'Class 12',
          subjectName: 'Physics',
          status: 'finalized',
          totalMarks: 300,
          createdAt,
        },
      ]),
    };

    const paperModel = {
      ...createCountModelMock([14, 3, 11, 5]),
      find: vi.fn(() => ({
        sort: vi.fn(() => ({
          limit: vi.fn(() => ({
            select: vi.fn(() => ({
              lean: vi.fn(() => leanMock),
            })),
          })),
        })),
      })),
    };

    const questionModel = createCountModelMock([240, 210, 18]);
    const blueprintModel = createCountModelMock([8, 6, 2, 4]);
    const standardModel = createCountModelMock([6, 5]);
    const subjectModel = createCountModelMock([12, 10]);

    const service = new DashboardService(
      paperModel as unknown as Model<GeneratedPaper>,
      questionModel as unknown as Model<Question>,
      blueprintModel as unknown as Model<Blueprint>,
      standardModel as unknown as Model<Standard>,
      subjectModel as unknown as Model<Subject>,
    );

    const result = await service.getSummary({
      id: 'user-1',
      role: 'school_admin',
      tenantId,
    });

    expect(result).toEqual({
      papers: { total: 14, draft: 3, finalized: 11, thisMonth: 5 },
      questions: { total: 240, active: 210, inactive: 30, thisWeek: 18 },
      blueprints: { total: 8, active: 6, draft: 2, recentlyUpdated: 4 },
      classes: {
        standardsTotal: 6,
        standardsActive: 5,
        subjectsTotal: 12,
        subjectsActive: 10,
      },
      recentPapers: [
        {
          id: paperId.toHexString(),
          title: 'JEE Main Full Mock Test 1',
          paperCode: 'PAPER-001',
          standardName: 'Class 12',
          subjectName: 'Physics',
          status: 'finalized',
          totalMarks: 300,
          createdAt: createdAt.toISOString(),
        },
      ],
    });
  });
});
