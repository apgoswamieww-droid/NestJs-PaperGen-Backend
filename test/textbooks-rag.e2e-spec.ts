import type { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Model } from 'mongoose';
import request from 'supertest';
import { PasswordService } from '../src/auth/password.service.js';
import { MailService } from '../src/mail/mail.service.js';
import {
  Chapter,
  type ChapterDocument,
} from '../src/schemas/chapter.schema.js';
import {
  DifficultyLevel,
  type DifficultyLevelDocument,
} from '../src/schemas/difficulty-level.schema.js';
import { Medium } from '../src/schemas/medium.schema.js';
import { PlatformAdmin } from '../src/schemas/platform-admin.schema.js';
import {
  QuestionType,
  type QuestionTypeDocument,
} from '../src/schemas/question-type.schema.js';
import { Standard } from '../src/schemas/standard.schema.js';
import { Subject } from '../src/schemas/subject.schema.js';
import { Tenant, type TenantDocument } from '../src/schemas/tenant.schema.js';
import { TextbookChunk } from '../src/schemas/textbook-chunk.schema.js';
import { User } from '../src/schemas/user.schema.js';
import {
  QUESTION_GENERATOR_PROVIDER,
  type QuestionGeneratorRequest,
} from '../src/school/ai-questions/ai-questions.types.js';
import { TRANSLATION_PROVIDER } from '../src/school/questions/translation/translation.types.js';

const PASSWORD = 'School@12345';
const ADMIN_EMAIL = 'super@rag.test';
const SCHOOL_ADMIN_EMAIL = 'principal@rag.test';
const TEACHER_EMAIL = 'teacher@rag.test';

function escapePdfLiteral(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function buildValidPdfBuffer(pages: string[][]): Buffer {
  const objects: string[] = [];
  const addObject = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObject('');
  const pagesId = addObject('');
  const fontId = addObject(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  );
  const pageIds: number[] = [];

  for (const lines of pages) {
    const streamCommands = [
      'BT',
      '/F1 12 Tf',
      '50 750 Td',
      ...lines.map((line, index) =>
        index === 0
          ? `(${escapePdfLiteral(line)}) Tj`
          : `0 -18 Td (${escapePdfLiteral(line)}) Tj`,
      ),
      'ET',
    ].join('\n');

    const contentId = addObject(
      `<< /Length ${Buffer.byteLength(streamCommands, 'ascii')} >>\nstream\n${streamCommands}\nendstream`,
    );
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );

    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] =
    `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`;

  let output = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(output, 'ascii'));
    output += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefStart = Buffer.byteLength(output, 'ascii');

  output += `xref\n0 ${objects.length + 1}\n`;
  output += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    output += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  output += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(output, 'ascii');
}

describe('Textbooks & Hybrid RAG (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let uploadDir: string;
  let chunkModel: Model<TextbookChunk>;
  let tenantModel: Model<Tenant>;

  let school: TenantDocument;
  let chapter: ChapterDocument;
  let mcqType: QuestionTypeDocument;
  let mediumDifficulty: DifficultyLevelDocument;

  let superAdminToken: string;
  let schoolAdminToken: string;
  let teacherToken: string;

  let capturedRagRequest: QuestionGeneratorRequest | null = null;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'pg-textbooks-e2e-'));
    mongo = await MongoMemoryServer.create();

    process.env['NODE_ENV'] = 'test';
    process.env['MONGODB_URI'] = mongo.getUri('papergen-textbooks-rag-test');
    process.env['JWT_APP_ACCESS_SECRET'] =
      'e2e-app-secret-0123456789abcdefghijklmnopqrstuvwxyz';
    process.env['JWT_ADMIN_ACCESS_SECRET'] =
      'e2e-admin-secret-0123456789abcdefghijklmnopqrstuv';
    process.env['JWT_ACCESS_TTL'] = '15m';
    process.env['THROTTLE_LIMIT'] = '1000';
    process.env['THROTTLE_TTL_SECONDS'] = '60';
    process.env['APP_URL'] = 'http://localhost:4200';
    process.env['STORAGE_DRIVER'] = 'local';
    process.env['STORAGE_LOCAL_DIR'] = uploadDir;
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
      .overrideProvider(QUESTION_GENERATOR_PROVIDER)
      .useValue({
        id: 'free_llm_router',
        generateQuestions: vi.fn((input: QuestionGeneratorRequest) => {
          capturedRagRequest = input;
          const citedPage = input.ragExcerpts?.[0]?.pageNumber ?? 1;

          return Promise.resolve({
            questions: Array.from({ length: input.count }, (_, idx) => ({
              text: `[RAG p.${citedPage}] Question ${idx + 1} grounded in textbook`,
              options: [
                { key: 'A', text: '$F = ma$', isCorrect: true },
                { key: 'B', text: '$F = m/a$', isCorrect: false },
                { key: 'C', text: '$F = v^2$', isCorrect: false },
                { key: 'D', text: '$F = mg/t$', isCorrect: false },
              ],
              answer: '$F = ma$',
              explanation: 'From textbook laws of motion excerpt.',
              tags: ['laws-of-motion'],
              sourcePage: citedPage,
            })),
            provider: 'free_llm_router',
            model: 'auto',
          });
        }),
      })
      .compile();

    app = configureApp(moduleFixture.createNestApplication());
    await app.init();

    const passwordHash = await app.get(PasswordService).hash(PASSWORD);
    const adminModel = app.get<Model<PlatformAdmin>>(
      getModelToken(PlatformAdmin.name),
    );
    const userModel = app.get<Model<User>>(getModelToken(User.name));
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

    tenantModel = app.get<Model<Tenant>>(getModelToken(Tenant.name));
    chunkModel = app.get<Model<TextbookChunk>>(
      getModelToken(TextbookChunk.name),
    );

    await adminModel.create({
      name: 'Super Owner',
      email: ADMIN_EMAIL,
      passwordHash,
      role: 'super_admin',
      status: 'active',
    });

    school = await tenantModel.create({
      name: 'Rag Model School',
      slug: 'rag-model-school',
      email: 'info@rag.test',
      status: 'active',
    });

    await userModel.create({
      tenantId: school._id,
      name: 'School Admin',
      email: SCHOOL_ADMIN_EMAIL,
      passwordHash,
      role: 'school_admin',
      status: 'active',
    });

    await userModel.create({
      tenantId: school._id,
      name: 'Teacher',
      email: TEACHER_EMAIL,
      passwordHash,
      role: 'teacher',
      status: 'active',
    });

    const english = await mediumModel.create({
      tenantId: school._id,
      name: 'English',
      nameKey: 'english',
      code: 'en',
      status: 'active',
    });
    const std11 = await standardModel.create({
      tenantId: school._id,
      mediumId: english._id,
      name: 'Standard 11',
      nameKey: 'standard 11',
      order: 11,
      equivalenceKey: 'std-11',
      status: 'active',
    });
    const physics = await subjectModel.create({
      tenantId: school._id,
      standardId: std11._id,
      name: 'Physics',
      nameKey: 'physics',
      order: 1,
      equivalenceKey: 'std-11-sub-1',
      status: 'active',
    });

    chapter = await chapterModel.create({
      tenantId: school._id,
      subjectId: physics._id,
      name: 'Laws of Motion',
      nameKey: 'laws of motion',
      referenceType: 'ncert',
      order: 1,
      equivalenceKey: 'std-11-sub-1-ch-1',
      status: 'active',
    });

    mcqType = await qtModel.create({
      tenantId: school._id,
      name: 'MCQ',
      nameKey: 'mcq',
      order: 1,
      status: 'active',
    });
    mediumDifficulty = await diffModel.create({
      tenantId: school._id,
      name: 'Medium',
      nameKey: 'medium',
      order: 2,
      status: 'active',
    });

    const adminLoginRes = await request(app.getHttpServer())
      .post('/api/admin/auth/login')
      .send({ email: ADMIN_EMAIL, password: PASSWORD })
      .expect(200);
    superAdminToken = (adminLoginRes.body as { accessToken: string })
      .accessToken;

    const schoolAdminRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: SCHOOL_ADMIN_EMAIL, password: PASSWORD, remember: false })
      .expect(200);
    schoolAdminToken = (schoolAdminRes.body as { accessToken: string })
      .accessToken;

    const teacherRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: TEACHER_EMAIL, password: PASSWORD, remember: false })
      .expect(200);
    teacherToken = (teacherRes.body as { accessToken: string }).accessToken;
  });

  afterAll(async () => {
    await app.close();
    await mongo.stop();
    await rm(uploadDir, { recursive: true, force: true });
  });

  it('indexes Super Admin platform PDF, enforces teacher upload restrictions, supports BYOS config, generates RAG questions, and shares school PDFs with Super Admin', async () => {
    const platformPdf = buildValidPdfBuffer([
      [
        'Chapter 1 Laws of Motion',
        'Inertia is the property of mass by which an object resists change in velocity.',
        'Newton first law explains equilibrium in an inertial frame of reference cleanly.',
      ],
      [
        'Newton Second Law and Impulse',
        'The rate of change of linear momentum equals net external force F = ma.',
        'Impulse equals force multiplied by time duration and equals change in momentum.',
      ],
    ]);

    const platformUpload = await request(app.getHttpServer())
      .post('/api/admin/textbooks/upload')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .field('title', 'NCERT Class 11 Physics')
      .field('board', 'ncert')
      .field('language', 'en')
      .field('materialType', 'textbook')
      .field('standardOrder', '11')
      .field('subjectName', 'Physics')
      .attach('file', platformPdf, {
        filename: 'ncert-physics-11.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const platformBook = platformUpload.body as {
      id: string;
      ingestionStatus: string;
      chunkCount: number;
      chaptersMap: Array<{ chapterOrder: number }>;
    };

    expect(platformBook.ingestionStatus).toBe('ready');
    expect(platformBook.chunkCount).toBeGreaterThanOrEqual(2);
    expect(platformBook.chaptersMap.length).toBeGreaterThanOrEqual(1);

    // Teacher cannot upload or configure BYOS storage
    await request(app.getHttpServer())
      .post('/api/textbooks/upload')
      .set('Authorization', `Bearer ${teacherToken}`)
      .field('title', 'Unauthorized Teacher PDF')
      .field('board', 'ncert')
      .field('language', 'en')
      .field('standardOrder', '11')
      .field('subjectName', 'Physics')
      .attach('file', platformPdf, {
        filename: 'teacher.pdf',
        contentType: 'application/pdf',
      })
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/textbooks/storage')
      .set('Authorization', `Bearer ${teacherToken}`)
      .expect(403);

    // School Admin configures encrypted Backblaze B2 credentials and switches back cleanly
    const byosSave = await request(app.getHttpServer())
      .patch('/api/textbooks/storage')
      .set('Authorization', `Bearer ${schoolAdminToken}`)
      .send({
        provider: 's3_custom',
        s3ProviderLabel: 'backblaze_b2',
        endpoint: 'https://s3.us-west-004.backblazeb2.com',
        region: 'us-west-004',
        bucket: 'school-free-bucket',
        accessKeyId: '005accesskeyxyz',
        secretAccessKey: 'super-secret-b2-token-12345',
      })
      .expect(200);

    const byosView = byosSave.body as {
      provider: string;
      hasSecretKey: boolean;
      accessKeyIdMasked: string;
    };

    expect(byosView.provider).toBe('s3_custom');
    expect(byosView.hasSecretKey).toBe(true);
    expect(byosView.accessKeyIdMasked).toBe('005a***xyz');

    const storedTenant = await tenantModel
      .findById(school._id)
      .select('+storageConfig.secretAccessKeyEncrypted')
      .exec();
    expect(storedTenant?.storageConfig?.secretAccessKeyEncrypted).not.toContain(
      'super-secret-b2-token-12345',
    );

    // Reset school storage back to platform_default (local disk driver in E2E) to test upload + Super Admin visibility
    await request(app.getHttpServer())
      .patch('/api/textbooks/storage')
      .set('Authorization', `Bearer ${schoolAdminToken}`)
      .send({ provider: 'platform_default' })
      .expect(200);

    const schoolPdf = buildValidPdfBuffer([
      [
        'Chapter 1 Custom Friction Notes',
        'Static friction opposes impending sliding motion up to coefficient mu times normal force.',
      ],
    ]);

    const schoolUpload = await request(app.getHttpServer())
      .post('/api/textbooks/upload')
      .set('Authorization', `Bearer ${schoolAdminToken}`)
      .field('title', 'School Friction Booklet')
      .field('board', 'gseb')
      .field('language', 'en')
      .field('materialType', 'notes')
      .field('standardOrder', '11')
      .field('subjectName', 'Physics')
      .attach('file', schoolPdf, {
        filename: 'friction-notes.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const schoolBook = schoolUpload.body as { id: string; scope: string };
    expect(schoolBook.scope).toBe('school');

    // Teacher sees both global & school books and runs AI Generator in textbook_rag mode
    const teacherList = await request(app.getHttpServer())
      .get('/api/textbooks')
      .set('Authorization', `Bearer ${teacherToken}`)
      .expect(200);

    expect((teacherList.body as { items: unknown[] }).items).toHaveLength(2);

    const ragGen = await request(app.getHttpServer())
      .post('/api/ai-questions/generate')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        mode: 'textbook_rag',
        textbookId: platformBook.id,
        ragQuery: 'Newton second law momentum F = ma',
        chapterId: chapter._id.toString(),
        questionTypeId: mcqType._id.toString(),
        difficultyLevelId: mediumDifficulty._id.toString(),
        count: 5,
      })
      .expect(201);

    expect(capturedRagRequest?.ragExcerpts?.length).toBeGreaterThanOrEqual(1);
    const ragBatch = ragGen.body as {
      mode: string;
      textbookId: string;
      items: Array<{ sourcePage: number | null; sourceExcerpt: string }>;
    };

    expect(ragBatch.mode).toBe('textbook_rag');
    expect(ragBatch.textbookId).toBe(platformBook.id);
    expect(ragBatch.items).toHaveLength(5);
    expect(ragBatch.items[0]?.sourcePage).toBeGreaterThanOrEqual(1);
    expect(ragBatch.items[0]?.sourceExcerpt.length).toBeGreaterThan(10);

    // Super Admin can list and download ANY school's uploaded PDF
    const adminList = await request(app.getHttpServer())
      .get('/api/admin/textbooks?scope=school')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);

    const schoolItems = (
      adminList.body as { items: Array<{ id: string; tenantName: string }> }
    ).items;

    expect(schoolItems).toHaveLength(1);
    expect(schoolItems[0]?.tenantName).toBe('Rag Model School');

    const downloadRes = await request(app.getHttpServer())
      .get(`/api/admin/textbooks/${schoolBook.id}/file`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);

    expect(downloadRes.headers['content-type']).toContain('application/pdf');

    // Deleting school book immediately frees Atlas M0 TextbookChunk documents
    await request(app.getHttpServer())
      .delete(`/api/textbooks/${schoolBook.id}`)
      .set('Authorization', `Bearer ${schoolAdminToken}`)
      .expect(204);

    const remainingSchoolChunks = await chunkModel
      .countDocuments({ textbookId: schoolBook.id })
      .exec();

    expect(remainingSchoolChunks).toBe(0);
  });
});
