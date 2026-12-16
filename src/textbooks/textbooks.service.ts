import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { Types, type Model, type QueryFilter } from 'mongoose';
import { Tenant } from '../schemas/tenant.schema.js';
import { TextbookChunk } from '../schemas/textbook-chunk.schema.js';
import {
  Textbook,
  type TextbookChapterRange,
  type TextbookDocument,
  type TextbookScope,
} from '../schemas/textbook.schema.js';
import { StorageAdapterService } from '../storage/storage-adapter.service.js';
import type {
  ListTextbooksQueryDto,
  UpdateChaptersMapDto,
  UploadTextbookDto,
} from './dto/textbooks.dto.js';
import { EmbeddingService } from './embedding.service.js';
import { PdfExtractorService } from './pdf-extractor.js';
import { quantizeVectorToInt8 } from './quantization.js';
import { chunkTextbookPages, detectChapterRanges } from './textbook-chunker.js';
import type { TextbookSummary, TextbooksPage } from './textbooks.types.js';

export interface TextbookUploadInput {
  scope: TextbookScope;
  tenantId: Types.ObjectId | null;
  uploadedByAdminId: Types.ObjectId | null;
  uploadedByUserId: Types.ObjectId | null;
  fileBuffer: Buffer;
  fileName: string;
  mimeType: string;
  dto: UploadTextbookDto;
}

export interface TextbookAccessScope {
  isSuperAdmin: boolean;
  tenantId: Types.ObjectId | null;
}

@Injectable()
export class TextbooksService {
  private readonly logger = new Logger(TextbooksService.name);
  private readonly activeIngestions = new Set<string>();

  constructor(
    @InjectModel(Textbook.name)
    private readonly textbookModel: Model<Textbook>,
    @InjectModel(TextbookChunk.name)
    private readonly chunkModel: Model<TextbookChunk>,
    @InjectModel(Tenant.name)
    private readonly tenantModel: Model<Tenant>,
    private readonly storage: StorageAdapterService,
    private readonly pdfExtractor: PdfExtractorService,
    private readonly embeddingService: EmbeddingService,
    private readonly configService: ConfigService,
  ) {}

  async upload(input: TextbookUploadInput): Promise<TextbookSummary> {
    if (!input.fileBuffer || input.fileBuffer.length === 0) {
      throw new BadRequestException('Uploaded PDF file is empty.');
    }

    const maxBytes =
      (this.configService.get<number>('storage.maxFileMb') ?? 300) *
      1024 *
      1024;

    if (input.fileBuffer.length > maxBytes) {
      throw new BadRequestException(
        `PDF exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      );
    }

    if (input.fileBuffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new BadRequestException('Only valid PDF documents are supported.');
    }

    const fileHash = createHash('sha256')
      .update(input.fileBuffer)
      .digest('hex');

    const duplicate = await this.textbookModel
      .findOne({
        scope: input.scope,
        tenantId: input.tenantId,
        fileHash,
        deletedAt: null,
      })
      .exec();

    if (duplicate) {
      throw new ConflictException(
        `This PDF is already uploaded as "${duplicate.title}".`,
      );
    }

    const safeFileName = sanitizeFileName(input.fileName);
    const relativeKey = `${input.scope === 'platform' ? 'platform' : `school-${input.tenantId?.toString() ?? 'unknown'}`}/${Date.now()}-${randomUUID().slice(0, 8)}-${safeFileName}`;
    const stored = await this.storage.putObject(
      input.tenantId,
      relativeKey,
      input.fileBuffer,
      input.mimeType || 'application/pdf',
    );

    const subjectKey = normalizeSubjectKey(
      input.dto.standardOrder,
      input.dto.subjectName,
    );

    const created = await this.textbookModel.create({
      scope: input.scope,
      tenantId: input.tenantId,
      title: input.dto.title,
      board: input.dto.board,
      language: input.dto.language,
      materialType: input.dto.materialType ?? 'textbook',
      standardOrder: input.dto.standardOrder,
      subjectName: input.dto.subjectName,
      subjectKey,
      editionYear: input.dto.editionYear?.trim() ?? '',
      fileName: safeFileName,
      mimeType: input.mimeType || 'application/pdf',
      fileSizeBytes: input.fileBuffer.length,
      fileHash,
      storageDriver: stored.driver,
      storageBucket: stored.bucket,
      storageKey: stored.key,
      totalPages: 0,
      processedPages: 0,
      ocrPagesCount: 0,
      chunkCount: 0,
      ingestionStatus: 'queued',
      ingestionProgress: 5,
      errorMessage: '',
      chaptersMap: [],
      uploadedByAdminId: input.uploadedByAdminId,
      uploadedByUserId: input.uploadedByUserId,
      deletedAt: null,
    });

    if (process.env['NODE_ENV'] === 'test') {
      await this.processBookIngestion(created._id, input.fileBuffer);
    } else {
      const uploadedBuffer = input.fileBuffer;

      setImmediate(() => {
        this.processBookIngestion(created._id, uploadedBuffer).catch(
          (err: unknown) => {
            this.logger.error(
              `Unhandled ingestion failure for ${created._id.toString()}: ${err instanceof Error ? err.message : String(err)}`,
            );
          },
        );
      });
    }

    const fresh = await this.textbookModel.findById(created._id).exec();

    return this.toSummary(fresh ?? created);
  }

  async processBookIngestion(
    bookId: Types.ObjectId,
    pdfBuffer: Buffer,
  ): Promise<void> {
    const lockKey = bookId.toString();

    if (this.activeIngestions.has(lockKey)) {
      this.logger.warn(
        `Ingestion already running for ${lockKey}; skipping duplicate trigger.`,
      );
      return;
    }

    this.activeIngestions.add(lockKey);
    const book = await this.textbookModel.findById(bookId).exec();

    if (!book || book.deletedAt !== null) {
      this.activeIngestions.delete(lockKey);
      return;
    }

    try {
      book.ingestionStatus = 'extracting';
      book.ingestionProgress = 10;
      book.errorMessage = '';
      await book.save();

      const { extracted, drafts, chaptersMap } = await this.extractAndChunkPdf(
        book,
        pdfBuffer,
      );

      await this.textbookModel
        .updateOne(
          { _id: book._id },
          {
            $set: {
              ingestionStatus: 'embedding',
              ingestionProgress: 70,
              totalPages: extracted.totalPages,
              processedPages: extracted.totalPages,
              ocrPagesCount: extracted.ocrPagesCount,
            },
          },
        )
        .exec();

      await this.chunkModel.deleteMany({ textbookId: book._id }).exec();

      const chapterCounts = new Map<number, number>();
      const chunkDocs: Array<Record<string, unknown>> = [];

      for (let i = 0; i < drafts.length; i += 1) {
        const draft = drafts[i]!;
        const embedded = await this.embeddingService.embedText(
          `${draft.heading}\n${draft.content}`,
        );
        const quantized = quantizeVectorToInt8(embedded.vector);

        if (draft.chapterOrder !== null) {
          chapterCounts.set(
            draft.chapterOrder,
            (chapterCounts.get(draft.chapterOrder) ?? 0) + 1,
          );
        }

        chunkDocs.push({
          textbookId: book._id,
          scope: book.scope,
          tenantId: book.tenantId,
          chapterOrder: draft.chapterOrder,
          equivalenceKey: draft.equivalenceKey,
          pageNumber: draft.pageNumber,
          chunkIndex: draft.chunkIndex,
          heading: draft.heading,
          content: draft.content,
          tokenEstimate: draft.tokenEstimate,
          keywords: draft.keywords,
          embeddingBuffer: quantized.buffer,
          embeddingScale: quantized.scale,
          embeddingDim: quantized.dim,
        });

        if ((i + 1) % 15 === 0 || i === drafts.length - 1) {
          const embedPct = Math.min(
            98,
            70 + Math.round(((i + 1) / Math.max(1, drafts.length)) * 28),
          );

          await this.textbookModel
            .updateOne(
              { _id: book._id },
              { $set: { ingestionProgress: embedPct } },
            )
            .exec();
        }
      }

      if (chunkDocs.length === 0) {
        throw new Error(
          'No readable text or OCR content could be extracted from this PDF. Verify the PDF is not password-protected or corrupt.',
        );
      }

      for (let start = 0; start < chunkDocs.length; start += 100) {
        await this.chunkModel.insertMany(chunkDocs.slice(start, start + 100));
      }

      const populatedMap: TextbookChapterRange[] = chaptersMap.map((entry) => ({
        chapterOrder: entry.chapterOrder,
        title: entry.title,
        equivalenceKey: entry.equivalenceKey,
        startPage: entry.startPage,
        endPage: entry.endPage,
        chunkCount: chapterCounts.get(entry.chapterOrder) ?? 0,
      }));

      await this.textbookModel
        .updateOne(
          { _id: book._id },
          {
            $set: {
              ingestionStatus: 'ready',
              ingestionProgress: 100,
              chaptersMap: populatedMap,
              chunkCount: chunkDocs.length,
              totalPages: extracted.totalPages,
              processedPages: extracted.totalPages,
              ocrPagesCount: extracted.ocrPagesCount,
              errorMessage: '',
            },
          },
        )
        .exec();
    } catch (error: unknown) {
      const reason =
        error instanceof Error ? error.message : 'PDF ingestion failed.';

      this.logger.error(
        `Textbook ingestion failed for ${bookId.toString()}: ${reason}`,
      );
      await this.textbookModel
        .updateOne(
          { _id: book._id },
          {
            $set: {
              ingestionStatus: 'failed',
              errorMessage: reason.slice(0, 500),
            },
          },
        )
        .exec();
    } finally {
      this.activeIngestions.delete(lockKey);
    }
  }

  private async extractAndChunkPdf(
    book: TextbookDocument,
    pdfBuffer: Buffer,
  ): Promise<{
    extracted: Awaited<ReturnType<PdfExtractorService['extractPages']>>;
    drafts: ReturnType<typeof chunkTextbookPages>;
    chaptersMap: TextbookChapterRange[];
  }> {
    let highestProgress = 10;

    const extracted = await this.pdfExtractor.extractPages(
      pdfBuffer,
      book.language,
      async (progress) => {
        const rawPct =
          progress.stage === 'extracting'
            ? 10 +
              Math.round(
                (progress.processedPages / Math.max(1, progress.totalPages)) *
                  25,
              )
            : 35 +
              Math.round(
                (progress.processedPages / Math.max(1, progress.totalPages)) *
                  33,
              );

        highestProgress = Math.max(highestProgress, Math.min(68, rawPct));

        await this.textbookModel
          .updateOne(
            { _id: book._id },
            {
              $set: {
                ingestionStatus: progress.stage,
                totalPages: progress.totalPages,
                processedPages: progress.processedPages,
                ocrPagesCount: progress.ocrPagesCount,
                ingestionProgress: highestProgress,
              },
            },
          )
          .exec();
      },
    );

    const chaptersMap =
      book.chaptersMap.length > 0
        ? book.chaptersMap
        : detectChapterRanges(extracted.pages, book.standardOrder);

    const targetChars =
      this.configService.get<number>('rag.chunkTargetChars') ?? 1800;
    const overlapChars =
      this.configService.get<number>('rag.chunkOverlapChars') ?? 240;

    const drafts = chunkTextbookPages(
      extracted.pages,
      chaptersMap,
      targetChars,
      overlapChars,
    );

    return { extracted, drafts, chaptersMap };
  }

  async list(
    access: TextbookAccessScope,
    query: ListTextbooksQueryDto,
  ): Promise<TextbooksPage> {
    const filter: QueryFilter<Textbook> = { deletedAt: null };

    if (access.isSuperAdmin) {
      if (query.scope) {
        filter.scope = query.scope;
      }

      if (query.tenantId) {
        filter.tenantId = new Types.ObjectId(query.tenantId);
      }
    } else if (access.tenantId) {
      if (query.scope === 'platform') {
        filter.scope = 'platform';
      } else if (query.scope === 'school') {
        filter.scope = 'school';
        filter.tenantId = access.tenantId;
      } else {
        filter.$or = [
          { scope: 'platform' },
          { scope: 'school', tenantId: access.tenantId },
        ];
      }
    } else {
      filter.scope = 'platform';
    }

    if (query.board) {
      filter.board = query.board;
    }

    if (query.language) {
      filter.language = query.language;
    }

    if (query.standardOrder !== undefined) {
      filter.standardOrder = query.standardOrder;
    }

    if (query.readyOnly) {
      filter.ingestionStatus = 'ready';
    }

    if (query.search) {
      const rx = new RegExp(escapeRegex(query.search), 'i');

      filter.$and = [
        ...(filter.$and ?? []),
        {
          $or: [{ title: rx }, { subjectName: rx }, { fileName: rx }],
        },
      ];
    }

    const [books, total] = await Promise.all([
      this.textbookModel
        .find(filter)
        .sort({ standardOrder: 1, scope: 1, createdAt: -1 })
        .skip((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .exec(),
      this.textbookModel.countDocuments(filter).exec(),
    ]);

    const tenantIds = Array.from(
      new Set(
        books
          .map((b) => b.tenantId?.toString() ?? null)
          .filter((id): id is string => id !== null),
      ),
    ).map((id) => new Types.ObjectId(id));

    const tenants =
      tenantIds.length > 0
        ? await this.tenantModel
            .find({ _id: { $in: tenantIds } })
            .select('name')
            .exec()
        : [];
    const tenantNames = new Map(tenants.map((t) => [t._id.toString(), t.name]));

    return {
      items: books.map((book) =>
        this.toSummary(
          book,
          book.tenantId
            ? (tenantNames.get(book.tenantId.toString()) ?? null)
            : null,
        ),
      ),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getById(
    bookId: string,
    access: TextbookAccessScope,
  ): Promise<TextbookSummary> {
    const book = await this.findAuthorizedBook(bookId, access, 'read');
    const tenantName = book.tenantId
      ? ((await this.tenantModel.findById(book.tenantId).select('name').exec())
          ?.name ?? null)
      : null;

    return this.toSummary(book, tenantName);
  }

  async downloadFile(
    bookId: string,
    access: TextbookAccessScope,
  ): Promise<{
    fileName: string;
    mimeType: string;
    buffer: Buffer;
    presignedUrl: string | null;
  }> {
    const book = await this.findAuthorizedBook(bookId, access, 'read');
    const result = await this.storage.readObject(
      {
        driver: book.storageDriver,
        bucket: book.storageBucket,
        key: book.storageKey,
      },
      book.tenantId,
    );

    return {
      fileName: book.fileName,
      mimeType: book.mimeType || 'application/pdf',
      buffer: result.buffer,
      presignedUrl: result.presignedUrl,
    };
  }

  async updateChaptersMap(
    bookId: string,
    access: TextbookAccessScope,
    dto: UpdateChaptersMapDto,
  ): Promise<TextbookSummary> {
    const book = await this.findAuthorizedBook(bookId, access, 'write');

    const sorted = [...dto.chaptersMap].sort(
      (a, b) => a.startPage - b.startPage || a.chapterOrder - b.chapterOrder,
    );

    for (const item of sorted) {
      if (item.endPage < item.startPage) {
        throw new BadRequestException(
          `Chapter "${item.title}" endPage must be >= startPage.`,
        );
      }
    }

    const updatedMap: TextbookChapterRange[] = [];

    for (const entry of sorted) {
      await this.chunkModel
        .updateMany(
          {
            textbookId: book._id,
            pageNumber: { $gte: entry.startPage, $lte: entry.endPage },
          },
          {
            $set: {
              chapterOrder: entry.chapterOrder,
              equivalenceKey: entry.equivalenceKey ?? null,
            },
          },
        )
        .exec();

      const count = await this.chunkModel
        .countDocuments({
          textbookId: book._id,
          chapterOrder: entry.chapterOrder,
        })
        .exec();

      updatedMap.push({
        chapterOrder: entry.chapterOrder,
        title: entry.title,
        equivalenceKey: entry.equivalenceKey ?? null,
        startPage: entry.startPage,
        endPage: entry.endPage,
        chunkCount: count,
      });
    }

    book.chaptersMap = updatedMap;
    await book.save();

    return this.getById(book._id.toString(), access);
  }

  async reprocess(
    bookId: string,
    access: TextbookAccessScope,
  ): Promise<TextbookSummary> {
    const book = await this.findAuthorizedBook(bookId, access, 'write');

    if (this.activeIngestions.has(book._id.toString())) {
      return this.getById(book._id.toString(), access);
    }

    const file = await this.storage.readObject(
      {
        driver: book.storageDriver,
        bucket: book.storageBucket,
        key: book.storageKey,
      },
      book.tenantId,
    );

    if (process.env['NODE_ENV'] === 'test') {
      await this.processBookIngestion(book._id, file.buffer);
    } else {
      await this.textbookModel
        .updateOne(
          { _id: book._id },
          {
            $set: {
              ingestionStatus: 'queued',
              ingestionProgress: 5,
              processedPages: 0,
              errorMessage: '',
            },
          },
        )
        .exec();

      const pdfBuffer = file.buffer;

      setImmediate(() => {
        this.processBookIngestion(book._id, pdfBuffer).catch((err: unknown) => {
          this.logger.error(
            `Unhandled reprocess failure for ${book._id.toString()}: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      });
    }

    return this.getById(book._id.toString(), access);
  }

  async softDelete(bookId: string, access: TextbookAccessScope): Promise<void> {
    const book = await this.findAuthorizedBook(bookId, access, 'write');

    // Reclaim Atlas M0 storage immediately by removing chunk vectors/text + remote PDF file.
    await Promise.all([
      this.chunkModel.deleteMany({ textbookId: book._id }).exec(),
      this.storage.deleteObject(
        {
          driver: book.storageDriver,
          bucket: book.storageBucket,
          key: book.storageKey,
        },
        book.tenantId,
      ),
    ]);

    book.deletedAt = new Date();
    book.chunkCount = 0;
    await book.save();
  }

  private async findAuthorizedBook(
    bookId: string,
    access: TextbookAccessScope,
    mode: 'read' | 'write',
  ): Promise<TextbookDocument> {
    if (!Types.ObjectId.isValid(bookId)) {
      throw new NotFoundException('Textbook was not found.');
    }

    const book = await this.textbookModel
      .findOne({ _id: new Types.ObjectId(bookId), deletedAt: null })
      .exec();

    if (!book) {
      throw new NotFoundException('Textbook was not found.');
    }

    if (access.isSuperAdmin) {
      return book;
    }

    const matchesTenant =
      access.tenantId !== null &&
      book.tenantId !== null &&
      book.tenantId.equals(access.tenantId);

    if (mode === 'write') {
      if (book.scope !== 'school' || !matchesTenant) {
        throw new NotFoundException('Textbook was not found.');
      }
      return book;
    }

    if (book.scope === 'platform' || matchesTenant) {
      return book;
    }

    throw new NotFoundException('Textbook was not found.');
  }

  private toSummary(
    book: TextbookDocument,
    tenantName: string | null = null,
  ): TextbookSummary {
    const createdAt = book.get('createdAt') as Date | undefined;
    const updatedAt = book.get('updatedAt') as Date | undefined;

    return {
      id: book._id.toString(),
      scope: book.scope,
      tenantId: book.tenantId?.toString() ?? null,
      tenantName,
      title: book.title,
      board: book.board,
      language: book.language,
      materialType: book.materialType,
      standardOrder: book.standardOrder,
      subjectName: book.subjectName,
      subjectKey: book.subjectKey,
      editionYear: book.editionYear,
      fileName: book.fileName,
      fileSizeBytes: book.fileSizeBytes,
      storageDriver: book.storageDriver,
      storageBucket: book.storageBucket,
      totalPages: book.totalPages,
      processedPages: book.processedPages,
      ocrPagesCount: book.ocrPagesCount,
      chunkCount: book.chunkCount,
      ingestionStatus: book.ingestionStatus,
      ingestionProgress: book.ingestionProgress,
      errorMessage: book.errorMessage,
      chaptersMap: (book.chaptersMap ?? []).map((entry) => ({
        chapterOrder: entry.chapterOrder,
        title: entry.title,
        equivalenceKey: entry.equivalenceKey,
        startPage: entry.startPage,
        endPage: entry.endPage,
        chunkCount: entry.chunkCount,
      })),
      createdAt: (createdAt ?? new Date()).toISOString(),
      updatedAt: (updatedAt ?? createdAt ?? new Date()).toISOString(),
    };
  }
}

function sanitizeFileName(name: string): string {
  const base = name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);

  return base !== '' ? base : 'textbook.pdf';
}

function normalizeSubjectKey(
  standardOrder: number,
  subjectName: string,
): string {
  const slug = subjectName
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

  return `std-${standardOrder}-${slug || 'subject'}`;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
