import type { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Types, type Model } from 'mongoose';
import request from 'supertest';
import { PasswordService } from '../src/auth/password.service.js';
import { MailService } from '../src/mail/mail.service.js';
import {
  BloomLevel,
  type BloomLevelDocument,
} from '../src/schemas/bloom-level.schema.js';
import {
  Chapter,
  type ChapterDocument,
} from '../src/schemas/chapter.schema.js';
import {
  DifficultyLevel,
  type DifficultyLevelDocument,
} from '../src/schemas/difficulty-level.schema.js';
import { Medium, type MediumDocument } from '../src/schemas/medium.schema.js';
import {
  QuestionType,
  type QuestionTypeDocument,
} from '../src/schemas/question-type.schema.js';
import { Question } from '../src/schemas/question.schema.js';
import {
  Standard,
  type StandardDocument,
} from '../src/schemas/standard.schema.js';
import {
  Subject,
  type SubjectDocument,
} from '../src/schemas/subject.schema.js';
import { Tenant } from '../src/schemas/tenant.schema.js';
import { Topic, type TopicDocument } from '../src/schemas/topic.schema.js';
import { User } from '../src/schemas/user.schema.js';
import {
  QUESTION_GENERATOR_PROVIDER,
  type QuestionGeneratorRequest,
} from '../src/school/ai-questions/ai-questions.types.js';
import { TRANSLATION_PROVIDER } from '../src/school/questions/translation/translation.types.js';

const PASSWORD = 'School@12345';
const TEACHER_EMAIL = 'teacher@aigen.test';
const STAFF_EMAIL = 'staff@aigen.test';

let app: INestApplication;
let mongo: MongoMemoryServer;
let questionModel: Model<Question>;

let enStandard: StandardDocument;
let guStandard: StandardDocument;
let enSubject: SubjectDocument;
let guSubject: SubjectDocument;
let enChapter: ChapterDocument;
let guChapter: ChapterDocument;
let enTopic: TopicDocument;
let mcqType: QuestionTypeDocument;
let shortType: QuestionTypeDocument;
let easyDifficulty: DifficultyLevelDocument;
let rememberBloom: BloomLevelDocument;

let teacherToken: string;
let staffToken: string;

function authRequest(
  method: 'get' | 'post' | 'delete',
  path: string,
  token: string,
) {
  return request(app.getHttpServer())
    [method](path)
    .set('Authorization', `Bearer ${token}`);
}

async function login(email: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ email, password: PASSWORD, remember: false })
    .expect(200);

  return (res.body as { accessToken: string }).accessToken;
}

describe('AI Questions Generator (e2e)', () => {
  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env['NODE_ENV'] = 'test';
    process.env['MONGODB_URI'] = mongo.getUri('papergen-ai-questions-test');
    process.env['JWT_APP_ACCESS_SECRET'] =
      'e2e-app-secret-0123456789abcdefghijklmnopqrstuvwxyz';
    process.env['JWT_ADMIN_ACCESS_SECRET'] =
      'e2e-admin-secret-0123456789abcdefghijklmnopqrstuv';
    process.env['JWT_ACCESS_TTL'] = '15m';
    process.env['THROTTLE_LIMIT'] = '1000';
    process.env['THROTTLE_TTL_SECONDS'] = '60';
    process.env['AUTH_LOCKOUT_ATTEMPTS'] = '3';
    process.env['AUTH_LOCKOUT_MINUTES'] = '15';
    process.env['APP_URL'] = 'http://localhost:4200';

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
      .useValue({
        id: 'free_llm_router',
        translateQuestion: vi.fn(
          (input: {
            targetLanguage: 'en' | 'gu';
            maskedText: string;
            maskedOptions: Array<{ key: string; text: string }>;
            maskedAnswer: string;
            maskedExplanation: string;
          }) =>
            Promise.resolve({
              text:
                input.targetLanguage === 'gu'
                  ? `ગુજરાતી: ${input.maskedText}`
                  : `English: ${input.maskedText}`,
              options: input.maskedOptions.map((opt) => ({
                key: opt.key,
                text: `ગુજ ${opt.text}`,
              })),
              answer: `ગુજ ${input.maskedAnswer}`,
              explanation: `ગુજ ${input.maskedExplanation}`,
              provider: 'free_llm_router',
              model: 'auto',
            }),
        ),
      })
      .overrideProvider(QUESTION_GENERATOR_PROVIDER)
      .useValue({
        id: 'free_llm_router',
        generateQuestions: vi.fn((input: QuestionGeneratorRequest) => {
          const items = Array.from({ length: input.count }, (_, idx) => {
            const num = idx + 1;

            if (input.format === 'mcq') {
              return {
                text: `[${input.mode}] Question ${num} for ${input.chapterName}: Find $x + ${num}$`,
                options: [
                  { key: 'A', text: `$${num}$`, isCorrect: false },
                  { key: 'B', text: `$${num + 1}$`, isCorrect: true },
                  { key: 'C', text: `$${num + 2}$`, isCorrect: false },
                  { key: 'D', text: `$${num + 3}$`, isCorrect: false },
                ],
                answer: `$${num + 1}$`,
                explanation: `Solved by adding ${num}.`,
                tags: ['algebra', input.mode],
              };
            }

            return {
              text: `[${input.mode}] Short Question ${num} for ${input.chapterName}`,
              options: [],
              answer: `Model answer ${num}`,
              explanation: `Step explanation ${num}.`,
              tags: ['concept'],
            };
          });

          return Promise.resolve({
            questions: items,
            provider: 'free_llm_router',
            model: 'auto',
          });
        }),
      })
      .compile();

    app = configureApp(moduleFixture.createNestApplication());
    await app.init();

    const passwordHash = await app.get(PasswordService).hash(PASSWORD);
    const tenantModel = app.get<Model<Tenant>>(getModelToken(Tenant.name));
    const userModel = app.get<Model<User>>(getModelToken(User.name));
    const mediumModel = app.get<Model<Medium>>(getModelToken(Medium.name));
    const standardModel = app.get<Model<Standard>>(
      getModelToken(Standard.name),
    );
    const subjectModel = app.get<Model<Subject>>(getModelToken(Subject.name));
    const chapterModel = app.get<Model<Chapter>>(getModelToken(Chapter.name));
    const topicModel = app.get<Model<Topic>>(getModelToken(Topic.name));
    const questionTypeModel = app.get<Model<QuestionType>>(
      getModelToken(QuestionType.name),
    );
    const difficultyLevelModel = app.get<Model<DifficultyLevel>>(
      getModelToken(DifficultyLevel.name),
    );
    const bloomLevelModel = app.get<Model<BloomLevel>>(
      getModelToken(BloomLevel.name),
    );

    questionModel = app.get<Model<Question>>(getModelToken(Question.name));

    const tenant = await tenantModel.create({
      name: 'AI Generator Academy',
      slug: 'ai-gen-academy',
      email: 'info@aigen.test',
      status: 'active',
    });

    await userModel.create({
      tenantId: tenant._id,
      name: 'Teacher',
      email: TEACHER_EMAIL,
      passwordHash,
      role: 'teacher',
      status: 'active',
    });
    await userModel.create({
      tenantId: tenant._id,
      name: 'Staff',
      email: STAFF_EMAIL,
      passwordHash,
      role: 'staff',
      status: 'active',
    });

    const english: MediumDocument = await mediumModel.create({
      tenantId: tenant._id,
      name: 'English',
      nameKey: 'english',
      code: 'en',
      status: 'active',
    });
    const gujarati: MediumDocument = await mediumModel.create({
      tenantId: tenant._id,
      name: 'Gujarati',
      nameKey: 'gujarati',
      code: 'gu',
      status: 'active',
    });

    enStandard = await standardModel.create({
      tenantId: tenant._id,
      mediumId: english._id,
      name: 'Standard 11',
      nameKey: 'standard 11',
      order: 11,
      equivalenceKey: 'std-11',
      status: 'active',
    });
    guStandard = await standardModel.create({
      tenantId: tenant._id,
      mediumId: gujarati._id,
      name: 'ધોરણ ૧૧',
      nameKey: 'ધોરણ ૧૧',
      order: 11,
      equivalenceKey: 'std-11',
      status: 'active',
    });

    enSubject = await subjectModel.create({
      tenantId: tenant._id,
      standardId: enStandard._id,
      name: 'Physics',
      nameKey: 'physics',
      order: 1,
      equivalenceKey: 'std-11-sub-1',
      status: 'active',
    });
    guSubject = await subjectModel.create({
      tenantId: tenant._id,
      standardId: guStandard._id,
      name: 'ભૌતિક વિજ્ઞાન',
      nameKey: 'ભૌતિક વિજ્ઞાન',
      order: 1,
      equivalenceKey: 'std-11-sub-1',
      status: 'active',
    });

    enChapter = await chapterModel.create({
      tenantId: tenant._id,
      subjectId: enSubject._id,
      name: 'Laws of Motion',
      nameKey: 'laws of motion',
      referenceType: 'ncert',
      order: 1,
      equivalenceKey: 'std-11-sub-1-ch-1',
      status: 'active',
    });
    guChapter = await chapterModel.create({
      tenantId: tenant._id,
      subjectId: guSubject._id,
      name: 'ગતિના નિયમો',
      nameKey: 'ગતિના નિયમો',
      referenceType: 'ncert',
      order: 1,
      equivalenceKey: 'std-11-sub-1-ch-1',
      status: 'active',
    });

    enTopic = await topicModel.create({
      tenantId: tenant._id,
      chapterId: enChapter._id,
      name: 'Newton Laws',
      nameKey: 'newton laws',
      order: 1,
      equivalenceKey: 'std-11-sub-1-ch-1-t-1',
      status: 'active',
    });
    await topicModel.create({
      tenantId: tenant._id,
      chapterId: guChapter._id,
      name: 'ન્યુટનના નિયમો',
      nameKey: 'ન્યુટનના નિયમો',
      order: 1,
      equivalenceKey: 'std-11-sub-1-ch-1-t-1',
      status: 'active',
    });

    mcqType = await questionTypeModel.create({
      tenantId: tenant._id,
      name: 'MCQ',
      nameKey: 'mcq',
      order: 1,
      status: 'active',
    });
    shortType = await questionTypeModel.create({
      tenantId: tenant._id,
      name: 'Short Answer',
      nameKey: 'short answer',
      order: 2,
      status: 'active',
    });
    easyDifficulty = await difficultyLevelModel.create({
      tenantId: tenant._id,
      name: 'Medium',
      nameKey: 'medium',
      order: 2,
      status: 'active',
    });
    rememberBloom = await bloomLevelModel.create({
      tenantId: tenant._id,
      name: 'Understand',
      nameKey: 'understand',
      order: 2,
      status: 'active',
    });

    teacherToken = await login(TEACHER_EMAIL);
    staffToken = await login(STAFF_EMAIL);
  });

  afterAll(async () => {
    await app.close();
    await mongo.stop();
  });

  it('rejects staff without questions.manage and enforces min 5 / max 15 count', async () => {
    await authRequest('post', '/api/ai-questions/generate', staffToken)
      .send({
        mode: 'syllabus',
        chapterId: enChapter._id.toString(),
        questionTypeId: mcqType._id.toString(),
        difficultyLevelId: easyDifficulty._id.toString(),
        count: 5,
      })
      .expect(403);

    await authRequest('post', '/api/ai-questions/generate', teacherToken)
      .send({
        mode: 'syllabus',
        chapterId: enChapter._id.toString(),
        questionTypeId: mcqType._id.toString(),
        difficultyLevelId: easyDifficulty._id.toString(),
        count: 4,
      })
      .expect(400);

    await authRequest('post', '/api/ai-questions/generate', teacherToken)
      .send({
        mode: 'syllabus',
        chapterId: enChapter._id.toString(),
        questionTypeId: mcqType._id.toString(),
        difficultyLevelId: easyDifficulty._id.toString(),
        count: 16,
      })
      .expect(400);
  });

  it('generates 5 bilingual drafts, regenerates one item, saves as inactive default, and keeps batch history', async () => {
    const genRes = await authRequest(
      'post',
      '/api/ai-questions/generate',
      teacherToken,
    )
      .send({
        mode: 'syllabus',
        chapterId: enChapter._id.toString(),
        topicId: enTopic._id.toString(),
        questionTypeId: mcqType._id.toString(),
        difficultyLevelId: easyDifficulty._id.toString(),
        bloomLevelId: rememberBloom._id.toString(),
        count: 5,
        customPrompt: 'Board level MCQs',
        includeBilingual: true,
      })
      .expect(201);

    const batch = genRes.body as {
      id: string;
      targetChapterId: string | null;
      items: Array<{
        draftId: string;
        text: string;
        options: Array<{ key: string; text: string; isCorrect: boolean }>;
        answer: string;
        explanation: string;
        tags: string[];
        translated: {
          text: string;
          options: Array<{ key: string; text: string; isCorrect: boolean }>;
          answer: string;
          explanation: string;
        } | null;
        status: string;
      }>;
    };

    expect(batch.items).toHaveLength(5);
    expect(batch.targetChapterId).toBe(guChapter._id.toString());
    expect(batch.items[0]?.translated?.text).toContain('ગુજરાતી:');

    const firstDraft = batch.items[0]!;
    const regenRes = await authRequest(
      'post',
      `/api/ai-questions/batches/${batch.id}/items/${firstDraft.draftId}/regenerate`,
      teacherToken,
    )
      .send({ customPrompt: 'Try another angle' })
      .expect(200);

    const regenBatch = regenRes.body as typeof batch;
    expect(regenBatch.items).toHaveLength(5);

    const saveRes = await authRequest(
      'post',
      `/api/ai-questions/batches/${batch.id}/save`,
      teacherToken,
    )
      .send({
        items: regenBatch.items.slice(0, 2).map((item) => ({
          draftId: item.draftId,
          text: item.text,
          options: item.options,
          answer: item.answer,
          explanation: item.explanation,
          tags: item.tags,
          translated: item.translated
            ? {
                text: item.translated.text,
                options: item.translated.options,
                answer: item.translated.answer,
                explanation: item.translated.explanation,
              }
            : null,
        })),
      })
      .expect(200);

    const saveBody = saveRes.body as {
      savedCount: number;
      defaultStatus: string;
      savedQuestions: Array<{
        id: string;
        status: string;
        generationSource: string;
        linkedTranslations: Array<{ id: string; status: string }>;
      }>;
    };

    expect(saveBody.savedCount).toBe(2);
    expect(saveBody.defaultStatus).toBe('inactive');
    expect(saveBody.savedQuestions[0]?.status).toBe('inactive');
    expect(saveBody.savedQuestions[0]?.generationSource).toBe('ai_generated');
    expect(saveBody.savedQuestions[0]?.linkedTranslations[0]?.status).toBe(
      'inactive',
    );

    const dbCount = await questionModel
      .countDocuments({
        aiBatchId: new Types.ObjectId(batch.id),
        generationSource: 'ai_generated',
        status: 'inactive',
      })
      .exec();
    expect(dbCount).toBe(4);

    const historyRes = await authRequest(
      'get',
      '/api/ai-questions/batches',
      teacherToken,
    ).expect(200);
    const historyBody = historyRes.body as {
      items: Array<{ id: string; savedCount: number; generatedCount: number }>;
    };
    const found = historyBody.items.find((entry) => entry.id === batch.id);

    expect(found?.generatedCount).toBe(5);
    expect(found?.savedCount).toBe(2);
  });

  it('supports context and variation modes for non-MCQ question types', async () => {
    const ctxRes = await authRequest(
      'post',
      '/api/ai-questions/generate',
      teacherToken,
    )
      .send({
        mode: 'context',
        chapterId: enChapter._id.toString(),
        questionTypeId: shortType._id.toString(),
        difficultyLevelId: easyDifficulty._id.toString(),
        count: 5,
        contextText:
          'Newton first law states that an object stays at rest or in uniform motion unless acted upon by an external force.',
      })
      .expect(201);

    const ctxBatch = ctxRes.body as {
      id: string;
      items: Array<{
        draftId: string;
        text: string;
        options: unknown[];
        answer: string;
        explanation: string;
        tags: string[];
      }>;
    };

    expect(ctxBatch.items).toHaveLength(5);
    expect(ctxBatch.items[0]?.options).toHaveLength(0);

    const savedCtx = await authRequest(
      'post',
      `/api/ai-questions/batches/${ctxBatch.id}/save`,
      teacherToken,
    )
      .send({
        items: [
          {
            draftId: ctxBatch.items[0]!.draftId,
            text: ctxBatch.items[0]!.text,
            options: ctxBatch.items[0]!.options,
            answer: ctxBatch.items[0]!.answer,
            explanation: ctxBatch.items[0]!.explanation,
            tags: ctxBatch.items[0]!.tags,
          },
        ],
      })
      .expect(200);
    const sourceQuestionId = (
      savedCtx.body as { savedQuestions: Array<{ id: string }> }
    ).savedQuestions[0]!.id;

    const varRes = await authRequest(
      'post',
      '/api/ai-questions/generate',
      teacherToken,
    )
      .send({
        mode: 'variation',
        chapterId: enChapter._id.toString(),
        questionTypeId: shortType._id.toString(),
        difficultyLevelId: easyDifficulty._id.toString(),
        sourceQuestionId,
        count: 5,
      })
      .expect(201);

    expect((varRes.body as { items: unknown[] }).items).toHaveLength(5);
  });
});
