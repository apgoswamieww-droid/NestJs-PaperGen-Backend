import type { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import ExcelJS from 'exceljs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import request from 'supertest';
import { PasswordService } from '../src/auth/password.service.js';
import { MailService } from '../src/mail/mail.service.js';
import { Chapter } from '../src/schemas/chapter.schema.js';
import { DifficultyLevel } from '../src/schemas/difficulty-level.schema.js';
import { Medium } from '../src/schemas/medium.schema.js';
import { QuestionType } from '../src/schemas/question-type.schema.js';
import { Question } from '../src/schemas/question.schema.js';
import { Standard } from '../src/schemas/standard.schema.js';
import { Subject } from '../src/schemas/subject.schema.js';
import { Tenant } from '../src/schemas/tenant.schema.js';
import { Topic } from '../src/schemas/topic.schema.js';
import { User } from '../src/schemas/user.schema.js';
import type { QuestionBankReportResponse } from '../src/school/reports/reports.types.js';
import { TRANSLATION_PROVIDER } from '../src/school/questions/translation/translation.types.js';

const PASSWORD = 'School@12345';

describe('Question Bank Reports Module (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let schoolAToken: string;
  let mediumEngId: string;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env['NODE_ENV'] = 'test';
    process.env['MONGODB_URI'] = mongo.getUri('papergen-reports-e2e');
    process.env['JWT_APP_ACCESS_SECRET'] =
      'e2e-app-secret-0123456789abcdefghijklmnopqrstuvwxyz';
    process.env['JWT_ADMIN_ACCESS_SECRET'] =
      'e2e-admin-secret-0123456789abcdefghijklmnopqrstuv';
    process.env['JWT_ACCESS_TTL'] = '15m';
    process.env['THROTTLE_LIMIT'] = '1000';
    process.env['THROTTLE_TTL_SECONDS'] = '60';
    process.env['APP_URL'] = 'http://localhost:4200';
    process.env['RAG_EMBEDDING_PROVIDER'] = 'lexical_only';

    const { AppModule } = await import('../src/app.module.js');
    const { configureApp } = await import('../src/configure-app.js');

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailService)
      .useValue({
        sendCredentials: vi.fn().mockResolvedValue(undefined),
        sendPasswordReset: vi.fn().mockResolvedValue(undefined),
        sendPasswordInvite: vi.fn().mockResolvedValue(undefined),
      })
      .overrideProvider(TRANSLATION_PROVIDER)
      .useValue({ id: 'free_llm_router', translateQuestion: vi.fn() })
      .compile();

    app = configureApp(moduleFixture.createNestApplication());
    await app.init();

    const hash = await app.get(PasswordService).hash(PASSWORD);
    const tenantModel = app.get<Model<Tenant>>(getModelToken(Tenant.name));
    const userModel = app.get<Model<User>>(getModelToken(User.name));
    const mediumModel = app.get<Model<Medium>>(getModelToken(Medium.name));
    const standardModel = app.get<Model<Standard>>(
      getModelToken(Standard.name),
    );
    const subjectModel = app.get<Model<Subject>>(getModelToken(Subject.name));
    const chapterModel = app.get<Model<Chapter>>(getModelToken(Chapter.name));
    const topicModel = app.get<Model<Topic>>(getModelToken(Topic.name));
    const qtModel = app.get<Model<QuestionType>>(
      getModelToken(QuestionType.name),
    );
    const diffModel = app.get<Model<DifficultyLevel>>(
      getModelToken(DifficultyLevel.name),
    );
    const questionModel = app.get<Model<Question>>(
      getModelToken(Question.name),
    );

    const schoolA = await tenantModel.create({
      name: 'Alpha Coaching',
      slug: 'alpha-coaching',
      email: 'info@alpha.test',
      city: 'Surat',
      status: 'active',
    });

    const schoolB = await tenantModel.create({
      name: 'Other School',
      slug: 'other-school',
      email: 'info@other.test',
      city: 'Vadodara',
      status: 'active',
    });

    const userA = await userModel.create({
      tenantId: schoolA._id,
      name: 'Admin A',
      email: 'admin-a@alpha.test',
      passwordHash: hash,
      role: 'school_admin',
      status: 'active',
    });

    const qtA = await qtModel.create({
      tenantId: schoolA._id,
      name: 'MCQ',
      nameKey: 'mcq',
      order: 1,
      status: 'active',
      deletedAt: null,
    });
    const diffA = await diffModel.create({
      tenantId: schoolA._id,
      name: 'Medium',
      nameKey: 'medium',
      order: 1,
      status: 'active',
      deletedAt: null,
    });

    const medEng = await mediumModel.create({
      tenantId: schoolA._id,
      name: 'English',
      nameKey: 'english',
      status: 'active',
      deletedAt: null,
    });
    mediumEngId = medEng._id.toString();

    const medGuj = await mediumModel.create({
      tenantId: schoolA._id,
      name: 'Gujarati',
      nameKey: 'gujarati',
      status: 'active',
      deletedAt: null,
    });

    const std11Eng = await standardModel.create({
      tenantId: schoolA._id,
      mediumId: medEng._id,
      name: 'Std 11',
      nameKey: 'std 11',
      order: 1,
      status: 'active',
      deletedAt: null,
    });
    const std12Guj = await standardModel.create({
      tenantId: schoolA._id,
      mediumId: medGuj._id,
      name: 'Std 12',
      nameKey: 'std 12',
      order: 1,
      status: 'active',
      deletedAt: null,
    });

    const subPhys = await subjectModel.create({
      tenantId: schoolA._id,
      standardId: std11Eng._id,
      name: 'Physics',
      nameKey: 'physics',
      order: 1,
      status: 'active',
      deletedAt: null,
    });
    const subChemGuj = await subjectModel.create({
      tenantId: schoolA._id,
      standardId: std12Guj._id,
      name: 'Chemistry',
      nameKey: 'chemistry',
      order: 1,
      status: 'active',
      deletedAt: null,
    });

    const chMotion = await chapterModel.create({
      tenantId: schoolA._id,
      subjectId: subPhys._id,
      name: 'Kinematics',
      nameKey: 'kinematics',
      referenceType: 'ncert',
      order: 1,
      status: 'active',
      deletedAt: null,
    });
    const chEmpty = await chapterModel.create({
      tenantId: schoolA._id,
      subjectId: subPhys._id,
      name: 'Gravitation',
      nameKey: 'gravitation',
      referenceType: 'ncert',
      order: 2,
      status: 'active',
      deletedAt: null,
    });
    const chOrganic = await chapterModel.create({
      tenantId: schoolA._id,
      subjectId: subChemGuj._id,
      name: 'Organic Basics',
      nameKey: 'organic basics',
      referenceType: 'other',
      order: 1,
      status: 'active',
      deletedAt: null,
    });

    const topicSpeed = await topicModel.create({
      tenantId: schoolA._id,
      chapterId: chMotion._id,
      name: 'Velocity & Acceleration',
      nameKey: 'velocity & acceleration',
      order: 1,
      status: 'active',
      deletedAt: null,
    });

    // School A questions:
    // chMotion: 2 active (1 topicSpeed, 1 unassigned), 1 inactive (topicSpeed), 1 deleted
    // chOrganic: 1 active GU AI question (unassigned topic)
    // chEmpty: 0 questions
    await questionModel.create([
      {
        tenantId: schoolA._id,
        chapterId: chMotion._id,
        topicId: topicSpeed._id,
        questionTypeId: qtA._id,
        difficultyLevelId: diffA._id,
        text: 'Active Topic Question',
        options: [],
        answer: 'A',
        status: 'active',
        language: 'en',
        generationSource: 'manual',
        createdBy: userA._id,
        updatedBy: userA._id,
        deletedAt: null,
      },
      {
        tenantId: schoolA._id,
        chapterId: chMotion._id,
        topicId: topicSpeed._id,
        questionTypeId: qtA._id,
        difficultyLevelId: diffA._id,
        text: 'Inactive Topic Question',
        options: [],
        answer: 'B',
        status: 'inactive',
        language: 'en',
        generationSource: 'ai_generated',
        createdBy: userA._id,
        updatedBy: userA._id,
        deletedAt: null,
      },
      {
        tenantId: schoolA._id,
        chapterId: chMotion._id,
        topicId: null,
        questionTypeId: qtA._id,
        difficultyLevelId: diffA._id,
        text: 'Active Unassigned Topic Question',
        options: [],
        answer: 'C',
        status: 'active',
        language: 'en',
        generationSource: 'manual',
        createdBy: userA._id,
        updatedBy: userA._id,
        deletedAt: null,
      },
      {
        tenantId: schoolA._id,
        chapterId: chMotion._id,
        topicId: topicSpeed._id,
        questionTypeId: qtA._id,
        difficultyLevelId: diffA._id,
        text: 'Deleted Question',
        options: [],
        answer: 'D',
        status: 'active',
        language: 'en',
        generationSource: 'manual',
        createdBy: userA._id,
        updatedBy: userA._id,
        deletedAt: new Date(),
      },
      {
        tenantId: schoolA._id,
        chapterId: chOrganic._id,
        topicId: null,
        questionTypeId: qtA._id,
        difficultyLevelId: diffA._id,
        text: 'Gujarati Active Question',
        options: [],
        answer: 'E',
        status: 'active',
        language: 'gu',
        generationSource: 'ai_generated',
        createdBy: userA._id,
        updatedBy: userA._id,
        deletedAt: null,
      },
    ]);

    // Seed School B data that must NEVER leak into School A's report
    const qtB = await qtModel.create({
      tenantId: schoolB._id,
      name: 'MCQ',
      nameKey: 'mcq',
      order: 1,
      status: 'active',
      deletedAt: null,
    });
    const diffB = await diffModel.create({
      tenantId: schoolB._id,
      name: 'Easy',
      nameKey: 'easy',
      order: 1,
      status: 'active',
      deletedAt: null,
    });
    const medB = await mediumModel.create({
      tenantId: schoolB._id,
      name: 'Hindi',
      nameKey: 'hindi',
      status: 'active',
      deletedAt: null,
    });
    const stdB = await standardModel.create({
      tenantId: schoolB._id,
      mediumId: medB._id,
      name: 'Std 10',
      nameKey: 'std 10',
      order: 1,
      status: 'active',
      deletedAt: null,
    });
    const subB = await subjectModel.create({
      tenantId: schoolB._id,
      standardId: stdB._id,
      name: 'Science',
      nameKey: 'science',
      order: 1,
      status: 'active',
      deletedAt: null,
    });
    const chB = await chapterModel.create({
      tenantId: schoolB._id,
      subjectId: subB._id,
      name: 'Secret Chapter',
      nameKey: 'secret chapter',
      referenceType: 'ncert',
      order: 1,
      status: 'active',
      deletedAt: null,
    });
    await questionModel.create({
      tenantId: schoolB._id,
      chapterId: chB._id,
      topicId: null,
      questionTypeId: qtB._id,
      difficultyLevelId: diffB._id,
      text: 'Tenant B question',
      options: [],
      answer: 'Z',
      status: 'active',
      language: 'en',
      generationSource: 'manual',
      createdBy: userA._id,
      updatedBy: userA._id,
      deletedAt: null,
    });
    void chEmpty;

    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'admin-a@alpha.test',
        password: PASSWORD,
        remember: false,
      })
      .expect(200);

    schoolAToken = (loginRes.body as { accessToken: string }).accessToken;
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  it('returns school-scoped question counts across the hierarchy and exports a valid Excel workbook', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/reports/question-bank')
      .set('Authorization', `Bearer ${schoolAToken}`)
      .expect(200);

    const body = res.body as QuestionBankReportResponse;
    expect(body.school.name).toBe('Alpha Coaching');
    expect(body.summary).toMatchObject({
      total: 4,
      active: 3,
      inactive: 1,
      deleted: 1,
      englishCount: 3,
      gujaratiCount: 1,
      manualCount: 2,
      aiGeneratedCount: 2,
      mediumCount: 2,
      standardCount: 2,
      subjectCount: 2,
      chapterCount: 3,
      emptyChapterCount: 1,
      topicCount: 1,
    });

    expect(
      body.byMedium.map((m) => [m.mediumName, m.total, m.active, m.inactive]),
    ).toEqual([
      ['English', 3, 2, 1],
      ['Gujarati', 1, 1, 0],
    ]);

    expect(body.byChapter.map((c) => [c.chapterName, c.total])).toEqual([
      ['Kinematics', 3],
      ['Organic Basics', 1],
      ['Gravitation', 0],
    ]);

    expect(
      body.byTopic.map((t) => [t.topicName, t.total, t.isUnassigned]),
    ).toEqual([
      ['Velocity & Acceleration', 2, false],
      ['General / Unassigned Topic', 1, true],
      ['General / Unassigned Topic', 1, true],
    ]);

    // Filter by mediumId + includeEmpty=false
    const filteredRes = await request(app.getHttpServer())
      .get('/api/reports/question-bank')
      .query({ mediumId: mediumEngId, includeEmpty: 'false' })
      .set('Authorization', `Bearer ${schoolAToken}`)
      .expect(200);

    const filtered = filteredRes.body as QuestionBankReportResponse;
    expect(filtered.summary.total).toBe(3);
    expect(filtered.byMedium).toHaveLength(1);
    expect(filtered.byChapter.map((c) => c.chapterName)).toEqual([
      'Kinematics',
    ]);

    // Export Excel (.xlsx)
    const exportRes = await request(app.getHttpServer())
      .get('/api/reports/question-bank/export')
      .query({ format: 'xlsx' })
      .set('Authorization', `Bearer ${schoolAToken}`)
      .buffer(true)
      .parse((resStream, callback) => {
        const chunks: Buffer[] = [];
        resStream.on('data', (chunk: Buffer) => chunks.push(chunk));
        resStream.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);

    expect(exportRes.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(exportRes.headers['content-disposition']).toContain('.xlsx');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(exportRes.body as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Summary',
      'Medium Wise',
      'Standard Wise',
      'Subject Wise',
      'Chapter Wise',
      'Topic Wise',
    ]);
  });
});
