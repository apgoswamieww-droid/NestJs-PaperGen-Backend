import type { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Types, type Model } from 'mongoose';
import request from 'supertest';
import { PasswordService } from '../src/auth/password.service.js';
import { MailService } from '../src/mail/mail.service.js';
import { BloomLevel } from '../src/schemas/bloom-level.schema.js';
import { Chapter } from '../src/schemas/chapter.schema.js';
import { DifficultyLevel } from '../src/schemas/difficulty-level.schema.js';
import { Medium } from '../src/schemas/medium.schema.js';
import { QuestionType } from '../src/schemas/question-type.schema.js';
import { Question } from '../src/schemas/question.schema.js';
import { Standard } from '../src/schemas/standard.schema.js';
import { Subject } from '../src/schemas/subject.schema.js';
import { Tenant } from '../src/schemas/tenant.schema.js';
import { TextbookChunk } from '../src/schemas/textbook-chunk.schema.js';
import { Textbook } from '../src/schemas/textbook.schema.js';
import { Topic } from '../src/schemas/topic.schema.js';
import { User } from '../src/schemas/user.schema.js';
import {
  QUESTION_GENERATOR_PROVIDER,
  type QuestionGeneratorRequest,
} from '../src/school/ai-questions/ai-questions.types.js';
import { AutoMcqService } from '../src/school/auto-mcq/auto-mcq.service.js';
import type {
  AutoMcqRunLogRecord,
  AutoMcqRunsPage,
  AutoMcqStatusResponse,
} from '../src/school/auto-mcq/auto-mcq.types.js';
import { TRANSLATION_PROVIDER } from '../src/school/questions/translation/translation.types.js';
import { LlmRouterService } from '../src/school/shared/llm-router.service.js';

const PASSWORD = 'School@12345';

describe('Hourly Auto-MCQ Generation Module (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let adminToken: string;
  let tenantId: Types.ObjectId;
  let seq = 0;
  let mockOnline = true;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env['NODE_ENV'] = 'test';
    process.env['MONGODB_URI'] = mongo.getUri('papergen-auto-mcq-e2e');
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
      .overrideProvider(LlmRouterService)
      .useValue({
        id: 'free_llm_router',
        checkHealth: vi.fn(async () => ({
          online: mockOnline,
          provider: 'free_llm_router',
          baseUrl: 'http://localhost:3001/v1',
          reason: mockOnline ? null : 'AI offline in test',
        })),
      })
      .overrideProvider(QUESTION_GENERATOR_PROVIDER)
      .useValue({
        id: 'mock_llm',
        generateQuestions: vi.fn((input: QuestionGeneratorRequest) => {
          const stems = [
            'Inertia resists sudden changes in velocity for any massive object moving uniformly.',
            'Momentum equals mass multiplied by instantaneous velocity along a straight path.',
            'Frictional force opposes relative slipping between two rough dry contact surfaces.',
            'Impulse delivered by net thrust equals change in total linear momentum.',
            'Tension inside an inextensible massless string transmits accelerating force cleanly.',
            'Centripetal acceleration always points radially inward during circular trajectory motion.',
            'Rocket propulsion demonstrates momentum conservation through high speed exhaust gases.',
            'Action reaction pairs act simultaneously upon two interacting separate physical bodies.',
            'Banking curved highway tracks reduces reliance upon static lateral tire friction.',
            'Equilibrium occurs whenever vector sum of external forces vanishes identically.',
            'Spring restoring tension increases linearly with elastic compression displacement distance.',
            'Normal reaction perpendicular pressure balances downward gravitational component cleanly.',
          ];
          const items = Array.from({ length: input.count }, () => {
            seq += 1;
            const stem = stems[(seq - 1) % stems.length];
            return {
              text: `${stem} (Case ${seq})`,
              options: [
                { key: 'A', text: `Correct ${seq}`, isCorrect: true },
                { key: 'B', text: `Option B ${seq}`, isCorrect: false },
                { key: 'C', text: `Option C ${seq}`, isCorrect: false },
                { key: 'D', text: `Option D ${seq}`, isCorrect: false },
              ],
              answer: `Correct ${seq}`,
              explanation: 'Derived directly from uploaded textbook excerpt.',
              tags: ['auto-mcq', input.subjectName.toLowerCase()],
              sourcePage: 12,
            };
          });
          return Promise.resolve({
            questions: items,
            provider: 'free_llm_router',
            model: 'mock-llm',
          });
        }),
      })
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
    const bloomModel = app.get<Model<BloomLevel>>(
      getModelToken(BloomLevel.name),
    );
    const textbookModel = app.get<Model<Textbook>>(
      getModelToken(Textbook.name),
    );
    const chunkModel = app.get<Model<TextbookChunk>>(
      getModelToken(TextbookChunk.name),
    );

    const school = await tenantModel.create({
      name: 'Auto Genius School',
      slug: 'auto-genius',
      email: 'admin@autogenius.test',
      status: 'active',
    });
    tenantId = school._id;

    await userModel.create({
      tenantId: school._id,
      name: 'Auto Admin',
      email: 'admin@autogenius.test',
      passwordHash: hash,
      role: 'school_admin',
      status: 'active',
    });

    await qtModel.create({
      tenantId: school._id,
      name: 'MCQ',
      nameKey: 'mcq',
      order: 1,
      status: 'active',
      deletedAt: null,
    });

    await diffModel.create([
      {
        tenantId: school._id,
        name: 'Easy',
        nameKey: 'easy',
        order: 1,
        status: 'active',
        deletedAt: null,
      },
      {
        tenantId: school._id,
        name: 'Medium',
        nameKey: 'medium',
        order: 2,
        status: 'active',
        deletedAt: null,
      },
    ]);

    await bloomModel.create([
      {
        tenantId: school._id,
        name: 'Remember',
        nameKey: 'remember',
        order: 1,
        status: 'active',
        deletedAt: null,
      },
      {
        tenantId: school._id,
        name: 'Apply',
        nameKey: 'apply',
        order: 2,
        status: 'active',
        deletedAt: null,
      },
    ]);

    const med = await mediumModel.create({
      tenantId: school._id,
      name: 'English',
      nameKey: 'english',
      status: 'active',
      deletedAt: null,
    });
    const std = await standardModel.create({
      tenantId: school._id,
      mediumId: med._id,
      name: 'Std 11',
      nameKey: 'std 11',
      order: 11,
      status: 'active',
      deletedAt: null,
    });
    const sub = await subjectModel.create({
      tenantId: school._id,
      standardId: std._id,
      name: 'Physics',
      nameKey: 'physics',
      order: 1,
      status: 'active',
      deletedAt: null,
    });
    const ch = await chapterModel.create({
      tenantId: school._id,
      subjectId: sub._id,
      name: 'Laws of Motion',
      nameKey: 'laws of motion',
      referenceType: 'ncert',
      order: 1,
      status: 'active',
      deletedAt: null,
    });
    await topicModel.create([
      {
        tenantId: school._id,
        chapterId: ch._id,
        name: 'Inertia',
        nameKey: 'inertia',
        order: 1,
        status: 'active',
        deletedAt: null,
      },
      {
        tenantId: school._id,
        chapterId: ch._id,
        name: 'Momentum',
        nameKey: 'momentum',
        order: 2,
        status: 'active',
        deletedAt: null,
      },
    ]);

    const book = await textbookModel.create({
      scope: 'school',
      tenantId: school._id,
      title: 'NCERT Class 11 Physics Vol 1',
      board: 'ncert',
      language: 'en',
      materialType: 'textbook',
      standardOrder: 11,
      subjectName: 'Physics',
      subjectKey: 'physics',
      fileName: 'physics11.pdf',
      fileSizeBytes: 1024,
      fileHash: 'hash-phy-11',
      storageDriver: 'local',
      storageKey: 'test/physics11.pdf',
      totalPages: 25,
      processedPages: 25,
      chunkCount: 2,
      ingestionStatus: 'ready',
      chaptersMap: [
        {
          chapterOrder: 1,
          title: 'Laws of Motion',
          equivalenceKey: null,
          startPage: 1,
          endPage: 25,
          chunkCount: 2,
        },
      ],
      deletedAt: null,
    });

    await chunkModel.create([
      {
        textbookId: book._id,
        scope: 'school',
        tenantId: school._id,
        chunkIndex: 0,
        chapterOrder: 1,
        pageNumber: 12,
        heading: 'Newton First Law',
        content:
          'Every body continues in its state of rest or uniform motion unless compelled by an external force.',
        keywords: ['newton', 'inertia', 'force', 'motion'],
        embeddingBuffer: null,
        embeddingScale: 0,
        embeddingDim: 0,
      },
      {
        textbookId: book._id,
        scope: 'school',
        tenantId: school._id,
        chunkIndex: 1,
        chapterOrder: 1,
        pageNumber: 15,
        heading: 'Linear Momentum',
        content: 'Momentum p = mv is the product of mass and velocity.',
        keywords: ['momentum', 'mass', 'velocity'],
        embeddingBuffer: null,
        embeddingScale: 0,
        embeddingDim: 0,
      },
    ]);

    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'admin@autogenius.test',
        password: PASSWORD,
        remember: false,
      })
      .expect(200);
    adminToken = (loginRes.body as { accessToken: string }).accessToken;
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  it('configures hourly generation, runs 10 textbook-grounded MCQs on demand, respects cooldown and offline checks', async () => {
    const initialRes = await request(app.getHttpServer())
      .get('/api/ai-questions/auto/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const initial = initialRes.body as AutoMcqStatusResponse;
    expect(initial.readyTextbooksCount).toBe(1);
    expect(initial.matchedChaptersCount).toBe(1);
    expect(initial.aiHealth.online).toBe(true);

    const putRes = await request(app.getHttpServer())
      .put('/api/ai-questions/auto/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        enabled: true,
        questionsPerRun: 10,
        intervalMinutes: 60,
        dailyCap: 100,
        defaultStatus: 'inactive',
      })
      .expect(200);

    expect((putRes.body as AutoMcqStatusResponse).config.enabled).toBe(true);

    const runRes = await request(app.getHttpServer())
      .post('/api/ai-questions/auto/run-now')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(200);

    const runLog = runRes.body as AutoMcqRunLogRecord;
    expect(runLog.status).toBe('completed');
    expect(runLog.savedCount).toBe(10);

    const questionModel = app.get<Model<Question>>(
      getModelToken(Question.name),
    );
    const savedCount = await questionModel.countDocuments({
      tenantId,
      generationSource: 'ai_generated',
      status: 'inactive',
    });
    expect(savedCount).toBe(10);

    // Cooldown prevents double generation inside 60 minutes
    const autoMcqService = app.get(AutoMcqService);
    const secondImmediate = await autoMcqService.runScheduledForTenant(
      tenantId,
      'hourly_cron',
    );
    expect(secondImmediate).toBeNull();

    // Run logs history lists our manual run
    const runsRes = await request(app.getHttpServer())
      .get('/api/ai-questions/auto/runs')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect((runsRes.body as AutoMcqRunsPage).items[0].savedCount).toBe(10);

    // Verify AI offline fails cleanly on manual run
    mockOnline = false;
    await request(app.getHttpServer())
      .post('/api/ai-questions/auto/run-now')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 2 })
      .expect(400);
  });
});
