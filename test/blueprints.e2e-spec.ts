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
import {
  ExamType,
  type ExamTypeDocument,
} from '../src/schemas/exam-type.schema.js';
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
import { Tenant, type TenantDocument } from '../src/schemas/tenant.schema.js';
import { User } from '../src/schemas/user.schema.js';
import { TRANSLATION_PROVIDER } from '../src/school/questions/translation/translation.types.js';

const PASSWORD = 'School@12345';
const ADMIN_EMAIL = 'admin@bp-test.school';

describe('Blueprints Competitive & Board Module (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let token: string;

  let school: TenantDocument;
  let english: MediumDocument;
  let gujarati: MediumDocument;
  let std12En: StandardDocument;
  let physicsEn: SubjectDocument;
  let chemistryEn: SubjectDocument;
  let phyChapterEn: ChapterDocument;
  let chemChapterEn: ChapterDocument;
  let guPhyChapter: ChapterDocument;
  let examType: ExamTypeDocument;
  let mcqType: QuestionTypeDocument;
  let easyDiff: DifficultyLevelDocument;
  let applyBloom: BloomLevelDocument;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();

    process.env['NODE_ENV'] = 'test';
    process.env['MONGODB_URI'] = mongo.getUri('papergen-blueprints-test');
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
      .useValue({
        id: 'free_llm_router',
        translateQuestion: vi.fn(),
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
    const examTypeModel = app.get<Model<ExamType>>(
      getModelToken(ExamType.name),
    );
    const qtModel = app.get<Model<QuestionType>>(
      getModelToken(QuestionType.name),
    );
    const diffModel = app.get<Model<DifficultyLevel>>(
      getModelToken(DifficultyLevel.name),
    );
    const bloomModel = app.get<Model<BloomLevel>>(
      getModelToken(BloomLevel.name),
    );
    const questionModel = app.get<Model<Question>>(
      getModelToken(Question.name),
    );

    school = await tenantModel.create({
      name: 'Apex JEE Academy',
      slug: 'apex-jee-academy',
      email: 'info@apex-jee.test',
      status: 'active',
    });

    await userModel.create({
      tenantId: school._id,
      name: 'Academic Head',
      email: ADMIN_EMAIL,
      passwordHash,
      role: 'school_admin',
      status: 'active',
    });

    english = await mediumModel.create({
      tenantId: school._id,
      name: 'English',
      nameKey: 'english',
      code: 'en',
      status: 'active',
    });
    gujarati = await mediumModel.create({
      tenantId: school._id,
      name: 'Gujarati',
      nameKey: 'gujarati',
      code: 'gu',
      status: 'active',
    });

    std12En = await standardModel.create({
      tenantId: school._id,
      mediumId: english._id,
      name: 'Standard 12',
      nameKey: 'standard 12',
      order: 12,
      equivalenceKey: 'std-12',
      status: 'active',
    });
    const std12Gu = await standardModel.create({
      tenantId: school._id,
      mediumId: gujarati._id,
      name: 'ધોરણ ૧૨',
      nameKey: 'std 12 gu',
      order: 12,
      equivalenceKey: 'std-12',
      status: 'active',
    });

    physicsEn = await subjectModel.create({
      tenantId: school._id,
      standardId: std12En._id,
      name: 'Physics',
      nameKey: 'physics',
      order: 1,
      equivalenceKey: 'std-12-sub-1',
      status: 'active',
    });
    chemistryEn = await subjectModel.create({
      tenantId: school._id,
      standardId: std12En._id,
      name: 'Chemistry',
      nameKey: 'chemistry',
      order: 2,
      equivalenceKey: 'std-12-sub-2',
      status: 'active',
    });

    const physicsGu = await subjectModel.create({
      tenantId: school._id,
      standardId: std12Gu._id,
      name: 'ભૌતિક વિજ્ઞાન',
      nameKey: 'physics gu',
      order: 1,
      equivalenceKey: 'std-12-sub-1',
      status: 'active',
    });
    await subjectModel.create({
      tenantId: school._id,
      standardId: std12Gu._id,
      name: 'રસાયણ વિજ્ઞાન',
      nameKey: 'chemistry gu',
      order: 2,
      equivalenceKey: 'std-12-sub-2',
      status: 'active',
    });

    phyChapterEn = await chapterModel.create({
      tenantId: school._id,
      subjectId: physicsEn._id,
      name: 'Electrostatics',
      nameKey: 'electrostatics',
      referenceType: 'ncert',
      order: 1,
      equivalenceKey: 'std-12-sub-1-ch-1',
      status: 'active',
    });
    chemChapterEn = await chapterModel.create({
      tenantId: school._id,
      subjectId: chemistryEn._id,
      name: 'Solutions',
      nameKey: 'solutions',
      referenceType: 'ncert',
      order: 1,
      equivalenceKey: 'std-12-sub-2-ch-1',
      status: 'active',
    });

    guPhyChapter = await chapterModel.create({
      tenantId: school._id,
      subjectId: physicsGu._id,
      name: 'સ્થિત વિદ્યુતશાસ્ત્ર',
      nameKey: 'electrostatics gu',
      referenceType: 'ncert',
      order: 1,
      equivalenceKey: 'std-12-sub-1-ch-1',
      status: 'active',
    });

    examType = await examTypeModel.create({
      tenantId: school._id,
      name: 'JEE Mock Test',
      nameKey: 'jee mock test',
      order: 1,
      status: 'active',
    });
    mcqType = await qtModel.create({
      tenantId: school._id,
      name: 'MCQ (Single Choice)',
      nameKey: 'mcq',
      order: 1,
      status: 'active',
    });
    easyDiff = await diffModel.create({
      tenantId: school._id,
      name: 'Medium',
      nameKey: 'medium',
      order: 2,
      status: 'active',
    });
    applyBloom = await bloomModel.create({
      tenantId: school._id,
      name: 'Apply',
      nameKey: 'apply',
      order: 3,
      status: 'active',
    });

    // Seed 3 active English Physics questions (2 paired with Gujarati) and 1 Chemistry question
    for (let i = 1; i <= 3; i += 1) {
      const groupId = i <= 2 ? new Types.ObjectId() : null;

      await questionModel.create({
        tenantId: school._id,
        chapterId: phyChapterEn._id,
        questionTypeId: mcqType._id,
        difficultyLevelId: easyDiff._id,
        bloomLevelId: applyBloom._id,
        text: `Physics JEE Q${i}`,
        options: [
          { key: 'A', text: '1', isCorrect: true },
          { key: 'B', text: '2', isCorrect: false },
          { key: 'C', text: '3', isCorrect: false },
          { key: 'D', text: '4', isCorrect: false },
        ],
        answer: 'A',
        language: 'en',
        translationGroupId: groupId,
        status: 'active',
      });

      if (groupId) {
        await questionModel.create({
          tenantId: school._id,
          chapterId: guPhyChapter._id,
          questionTypeId: mcqType._id,
          difficultyLevelId: easyDiff._id,
          bloomLevelId: applyBloom._id,
          text: `ભૌતિક વિજ્ઞાન JEE Q${i}`,
          options: [
            { key: 'A', text: '1', isCorrect: true },
            { key: 'B', text: '2', isCorrect: false },
            { key: 'C', text: '3', isCorrect: false },
            { key: 'D', text: '4', isCorrect: false },
          ],
          answer: 'A',
          language: 'gu',
          translationGroupId: groupId,
          status: 'active',
        });
      }
    }

    await questionModel.create({
      tenantId: school._id,
      chapterId: chemChapterEn._id,
      questionTypeId: mcqType._id,
      difficultyLevelId: easyDiff._id,
      bloomLevelId: applyBloom._id,
      text: 'Chemistry JEE Q1',
      options: [
        { key: 'A', text: 'Molarity', isCorrect: true },
        { key: 'B', text: 'Molality', isCorrect: false },
      ],
      answer: 'A',
      language: 'en',
      status: 'active',
    });

    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: ADMIN_EMAIL, password: PASSWORD, remember: false })
      .expect(200);

    token = (loginRes.body as { accessToken: string }).accessToken;
  });

  afterAll(async () => {
    await app.close();
    await mongo.stop();
  });

  it('creates multi-subject competitive JEE blueprint, enforces active marks balance, detects bank shortages, and clones cross-medium via equivalenceKey', async () => {
    // 1. Save unbalanced draft first (totalMarks = 20, sections sum = 16)
    const draftRes = await request(app.getHttpServer())
      .post('/api/blueprints')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'JEE Main Mini Mock',
        code: 'JEE-MINI-01',
        examCategory: 'competitive',
        examBoardOrTrack: 'jee_main',
        examTypeId: examType._id.toString(),
        mediumId: english._id.toString(),
        standardId: std12En._id.toString(),
        subjectId: physicsEn._id.toString(),
        multiSubject: true,
        languageMode: 'bilingual',
        totalMarks: 20,
        passingMarks: 8,
        durationMinutes: 30,
        status: 'draft',
        sections: [
          {
            sectionKey: 'P',
            title: 'Physics (+4/-1)',
            order: 1,
            subjectId: physicsEn._id.toString(),
            choiceMode: 'attempt_any_n',
            rules: [
              {
                ruleId: 'r-phy',
                order: 1,
                questionTypeId: mcqType._id.toString(),
                questionCount: 3,
                attemptCount: 2,
                marksPerQuestion: 4,
                negativeMarksPerQuestion: 1,
                chapterIds: [phyChapterEn._id.toString()],
                requireBilingualPair: true,
              },
            ],
          },
          {
            sectionKey: 'C',
            title: 'Chemistry (+4/-1)',
            order: 2,
            subjectId: chemistryEn._id.toString(),
            choiceMode: 'all_compulsory',
            rules: [
              {
                ruleId: 'r-chem',
                order: 1,
                questionTypeId: mcqType._id.toString(),
                questionCount: 2,
                attemptCount: 2,
                marksPerQuestion: 4,
                negativeMarksPerQuestion: 1,
                chapterIds: [chemChapterEn._id.toString()],
                requireBilingualPair: false,
              },
            ],
          },
        ],
      })
      .expect(201);

    const bpId = (draftRes.body as { id: string }).id;
    expect((draftRes.body as { marksBalanced: boolean }).marksBalanced).toBe(
      false,
    );

    // 2. Activating unbalanced blueprint fails 400
    await request(app.getHttpServer())
      .patch(`/api/blueprints/${bpId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'active' })
      .expect(400);

    // 3. Check availability -> Physics requires 3 bilingual pairs (only 2 exist!), Chemistry requires 2 (only 1 exists!)
    const availRes = await request(app.getHttpServer())
      .get(`/api/blueprints/${bpId}/availability`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const report = availRes.body as {
      overallReadiness: string;
      totalShortage: number;
      rules: Array<{
        ruleId: string;
        availableCount: number;
        shortageCount: number;
      }>;
    };

    expect(report.overallReadiness).toBe('shortage');
    expect(report.totalShortage).toBe(2);
    expect(report.rules[0]).toMatchObject({
      ruleId: 'r-phy',
      availableCount: 2,
      shortageCount: 1,
    });
    expect(report.rules[1]).toMatchObject({
      ruleId: 'r-chem',
      availableCount: 1,
      shortageCount: 1,
    });

    // 4. Fix totalMarks to 16 and activate
    const updatedRes = await request(app.getHttpServer())
      .patch(`/api/blueprints/${bpId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ totalMarks: 16, status: 'active' })
      .expect(200);

    expect(
      updatedRes.body as { status: string; marksBalanced: boolean },
    ).toMatchObject({
      status: 'active',
      marksBalanced: true,
    });

    // 5. Cross-medium clone English -> Gujarati via equivalenceKey
    const cloneRes = await request(app.getHttpServer())
      .post(`/api/blueprints/${bpId}/clone`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'JEE Main Mini Mock (Gujarati)',
        targetMediumId: gujarati._id.toString(),
      })
      .expect(201);

    const cloned = cloneRes.body as {
      mediumId: string;
      status: string;
      sections: Array<{ rules: Array<{ chapterIds: string[] }> }>;
    };

    expect(cloned.mediumId).toBe(gujarati._id.toString());
    expect(cloned.status).toBe('draft');
    expect(cloned.sections[0]?.rules[0]?.chapterIds).toContain(
      guPhyChapter._id.toString(),
    );
  });
});
