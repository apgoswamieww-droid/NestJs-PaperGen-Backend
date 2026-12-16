import type { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Types, type Model } from 'mongoose';
import request from 'supertest';
import { PasswordService } from '../src/auth/password.service.js';
import { MailService } from '../src/mail/mail.service.js';
import { Chapter } from '../src/schemas/chapter.schema.js';
import { DifficultyLevel } from '../src/schemas/difficulty-level.schema.js';
import { ExamType } from '../src/schemas/exam-type.schema.js';
import { Medium } from '../src/schemas/medium.schema.js';
import { QuestionType } from '../src/schemas/question-type.schema.js';
import { Question } from '../src/schemas/question.schema.js';
import { Standard } from '../src/schemas/standard.schema.js';
import { Subject } from '../src/schemas/subject.schema.js';
import { Tenant } from '../src/schemas/tenant.schema.js';
import { User } from '../src/schemas/user.schema.js';
import { TRANSLATION_PROVIDER } from '../src/school/questions/translation/translation.types.js';

const PASSWORD = 'School@12345';

describe('Generate Paper & My Papers Module (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let adminToken: string;
  let blueprintId: string;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env['NODE_ENV'] = 'test';
    process.env['MONGODB_URI'] = mongo.getUri('papergen-papers-e2e');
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
    const examTypeModel = app.get<Model<ExamType>>(
      getModelToken(ExamType.name),
    );
    const mediumModel = app.get<Model<Medium>>(getModelToken(Medium.name));
    const standardModel = app.get<Model<Standard>>(
      getModelToken(Standard.name),
    );
    const subjectModel = app.get<Model<Subject>>(getModelToken(Subject.name));
    const chapterModel = app.get<Model<Chapter>>(getModelToken(Chapter.name));
    const qtModel = app.get<Model<QuestionType>>(
      getModelToken(QuestionType.name),
    );
    const diffModel = app.get<Model<DifficultyLevel>>(
      getModelToken(DifficultyLevel.name),
    );
    const questionModel = app.get<Model<Question>>(
      getModelToken(Question.name),
    );

    const school = await tenantModel.create({
      name: 'Sigma JEE Institute',
      slug: 'sigma-jee',
      email: 'info@sigma.test',
      city: 'Ahmedabad',
      status: 'active',
    });

    await userModel.create({
      tenantId: school._id,
      name: 'Academic Coordinator',
      email: 'admin@sigma.test',
      passwordHash: hash,
      role: 'school_admin',
      status: 'active',
    });

    const examType = await examTypeModel.create({
      tenantId: school._id,
      name: 'JEE Main Test Series',
      nameKey: 'jee main test series',
      order: 1,
      status: 'active',
    });
    const eng = await mediumModel.create({
      tenantId: school._id,
      name: 'English',
      nameKey: 'english',
      code: 'en',
      status: 'active',
    });
    const guj = await mediumModel.create({
      tenantId: school._id,
      name: 'Gujarati',
      nameKey: 'gujarati',
      code: 'gu',
      status: 'active',
    });
    const stdEn = await standardModel.create({
      tenantId: school._id,
      mediumId: eng._id,
      name: 'Standard 12',
      nameKey: 'standard 12',
      order: 12,
      equivalenceKey: 'std-12',
      status: 'active',
    });
    const stdGu = await standardModel.create({
      tenantId: school._id,
      mediumId: guj._id,
      name: 'ધોરણ ૧૨',
      nameKey: 'std 12 gu',
      order: 12,
      equivalenceKey: 'std-12',
      status: 'active',
    });
    const phyEn = await subjectModel.create({
      tenantId: school._id,
      standardId: stdEn._id,
      name: 'Physics',
      nameKey: 'physics',
      order: 1,
      equivalenceKey: 'std-12-sub-1',
      status: 'active',
    });
    const phyGu = await subjectModel.create({
      tenantId: school._id,
      standardId: stdGu._id,
      name: 'ભૌતિક વિજ્ઞાન',
      nameKey: 'phy gu',
      order: 1,
      equivalenceKey: 'std-12-sub-1',
      status: 'active',
    });
    const chEn = await chapterModel.create({
      tenantId: school._id,
      subjectId: phyEn._id,
      name: 'Current Electricity',
      nameKey: 'current electricity',
      order: 1,
      equivalenceKey: 'std-12-sub-1-ch-1',
      status: 'active',
    });
    const chGu = await chapterModel.create({
      tenantId: school._id,
      subjectId: phyGu._id,
      name: 'વિદ્યુત પ્રવાહ',
      nameKey: 'current gu',
      order: 1,
      equivalenceKey: 'std-12-sub-1-ch-1',
      status: 'active',
    });
    const mcq = await qtModel.create({
      tenantId: school._id,
      name: 'MCQ',
      nameKey: 'mcq',
      order: 1,
      status: 'active',
    });
    const diff = await diffModel.create({
      tenantId: school._id,
      name: 'Medium',
      nameKey: 'medium',
      order: 2,
      status: 'active',
    });

    // Seed 5 bilingual paired active questions (3 needed + extras for slot swap!)
    for (let i = 1; i <= 5; i += 1) {
      const gid = new Types.ObjectId();

      await questionModel.create([
        {
          tenantId: school._id,
          chapterId: chEn._id,
          questionTypeId: mcq._id,
          difficultyLevelId: diff._id,
          text: `Ohm law question ${i}`,
          options: [
            { key: 'A', text: 'V = IR', isCorrect: true },
            { key: 'B', text: 'V = I/R', isCorrect: false },
            { key: 'C', text: 'I = VR', isCorrect: false },
            { key: 'D', text: 'R = VI', isCorrect: false },
          ],
          answer: 'A',
          explanation: `Explanation EN ${i}`,
          language: 'en',
          translationGroupId: gid,
          status: 'active',
        },
        {
          tenantId: school._id,
          chapterId: chGu._id,
          questionTypeId: mcq._id,
          difficultyLevelId: diff._id,
          text: `ઓહ્મનો નિયમ પ્રશ્ન ${i}`,
          options: [
            { key: 'A', text: 'V = IR', isCorrect: true },
            { key: 'B', text: 'V = I/R', isCorrect: false },
            { key: 'C', text: 'I = VR', isCorrect: false },
            { key: 'D', text: 'R = VI', isCorrect: false },
          ],
          answer: 'A',
          explanation: `સમજૂતી GU ${i}`,
          language: 'gu',
          translationGroupId: gid,
          status: 'active',
        },
      ]);
    }

    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@sigma.test', password: PASSWORD, remember: false })
      .expect(200);
    adminToken = (loginRes.body as { accessToken: string }).accessToken;

    const bpRes = await request(app.getHttpServer())
      .post('/api/blueprints')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'JEE Physics Test 1',
        examCategory: 'competitive',
        examBoardOrTrack: 'jee_main',
        examTypeId: examType._id.toString(),
        mediumId: eng._id.toString(),
        standardId: stdEn._id.toString(),
        subjectId: phyEn._id.toString(),
        languageMode: 'bilingual',
        totalMarks: 12,
        passingMarks: 4,
        durationMinutes: 20,
        status: 'active',
        sections: [
          {
            sectionKey: 'A',
            title: 'Physics MCQs',
            order: 1,
            choiceMode: 'all_compulsory',
            rules: [
              {
                ruleId: 'r-phy',
                order: 1,
                questionTypeId: mcq._id.toString(),
                questionCount: 3,
                attemptCount: 3,
                marksPerQuestion: 4,
                negativeMarksPerQuestion: 1,
                chapterIds: [chEn._id.toString()],
                requireBilingualPair: true,
              },
            ],
          },
        ],
      })
      .expect(201);

    blueprintId = (bpRes.body as { id: string }).id;
  });

  afterAll(async () => {
    await app.close();
    await mongo.stop();
  });

  it('generates multi-set bilingual competitive paper, fetches swap candidates, swaps slot, finalizes paper, and locks edits', async () => {
    const genRes = await request(app.getHttpServer())
      .post('/api/papers/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        blueprintId,
        title: 'JEE Main Bilingual Mock 01',
        setCount: 3,
        shuffleOptions: true,
        paperLayout: 'two_column',
        bilingualLayout: 'stacked',
      })
      .expect(201);

    const paper = genRes.body as {
      id: string;
      status: string;
      paperLayout: string;
      schoolBranding: { name: string };
      sets: Array<{ setCode: string }>;
      sections: Array<{
        items: Array<{
          slotId: string;
          questionId: string;
          secondary: { text: string } | null;
        }>;
      }>;
    };

    expect(paper.status).toBe('draft');
    expect(paper.paperLayout).toBe('two_column');
    expect(paper.schoolBranding.name).toBe('Sigma JEE Institute');
    expect(paper.sets.map((s) => s.setCode)).toEqual(['A', 'B', 'C']);
    expect(paper.sections[0]?.items).toHaveLength(3);
    expect(paper.sections[0]?.items[0]?.secondary?.text).toContain(
      'ઓહ્મનો નિયમ',
    );

    const firstSlot = paper.sections[0]!.items[0]!;

    // Candidates list returns the 2 unused questions
    const candRes = await request(app.getHttpServer())
      .get(`/api/papers/${paper.id}/slots/${firstSlot.slotId}/candidates`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const candidates = candRes.body as Array<{ questionId: string }>;
    expect(candidates).toHaveLength(2);

    const chosenId = candidates[0]!.questionId;

    // Swap slot with chosen candidate
    const swapRes = await request(app.getHttpServer())
      .post(`/api/papers/${paper.id}/slots/${firstSlot.slotId}/swap`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ replacementQuestionId: chosenId })
      .expect(201);

    const swapped = swapRes.body as {
      sections: Array<{ items: Array<{ questionId: string }> }>;
    };
    expect(swapped.sections[0]?.items[0]?.questionId).toBe(chosenId);

    // Finalize paper -> status finalized & blueprint usageCount increments
    const finRes = await request(app.getHttpServer())
      .post(`/api/papers/${paper.id}/finalize`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect((finRes.body as { status: string }).status).toBe('finalized');

    // Swapping on finalized paper is rejected
    await request(app.getHttpServer())
      .post(`/api/papers/${paper.id}/slots/${firstSlot.slotId}/swap`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(400);

    const bpAfter = await request(app.getHttpServer())
      .get(`/api/blueprints/${blueprintId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect((bpAfter.body as { usageCount: number }).usageCount).toBe(1);
  });
});
