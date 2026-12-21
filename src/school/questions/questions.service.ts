import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Types, type Model, type QueryFilter } from 'mongoose';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { StorageAdapterService } from '../../storage/storage-adapter.service.js';
import { BloomLevel } from '../../schemas/bloom-level.schema.js';
import { Chapter } from '../../schemas/chapter.schema.js';
import { DifficultyLevel } from '../../schemas/difficulty-level.schema.js';
import { Medium } from '../../schemas/medium.schema.js';
import { QuestionType } from '../../schemas/question-type.schema.js';
import {
  Question,
  type QuestionDocument,
  type QuestionGenerationSource,
  type QuestionLanguage,
  type QuestionOption,
  type QuestionStatus,
  type TranslationStatus,
} from '../../schemas/question.schema.js';
import { Standard } from '../../schemas/standard.schema.js';
import { Subject } from '../../schemas/subject.schema.js';
import { Topic } from '../../schemas/topic.schema.js';
import { User } from '../../schemas/user.schema.js';
import { inferLanguageFromMedium } from '../shared/bilingual.utils.js';
import type {
  BulkTranslateQuestionsDto,
  CreateBilingualQuestionDto,
  GenerateTranslationDto,
  MapTargetQueryDto,
  TranslateQuestionDraftDto,
} from './dto/bilingual-question.dto.js';
import type { CreateQuestionDto } from './dto/create-question.dto.js';
import type {
  ListQuestionsQueryDto,
  TranslationStateFilter,
} from './dto/list-questions-query.dto.js';
import type { UpdateQuestionDto } from './dto/update-question.dto.js';
import {
  hasQuestionAnswer,
  normalizeFigureUrl,
  normalizeQuestionOptions,
  normalizeQuestionTags,
  type QuestionOptionValue,
} from './question-options.js';
import { sanitizeFigureSvg } from './figure-svg.sanitizer.js';
import type {
  BilingualQuestionResult,
  BulkTranslateQuestionsResult,
  CrossMediumTargetMapping,
  LinkedTranslationSummary,
  QuestionListItem,
  QuestionRecord,
  QuestionsPage,
  QuestionsSummary,
  TranslateQuestionDraftResult,
} from './questions.types.js';
import { CrossMediumMapperService } from './translation/cross-medium-mapper.service.js';
import { QuestionTranslationService } from './translation/question-translation.service.js';

interface ChapterDetail {
  name: string;
  subjectId: Types.ObjectId;
}

interface SubjectDetail {
  name: string;
  standardId: Types.ObjectId;
}

interface StandardDetail {
  name: string;
  mediumId: Types.ObjectId;
}

interface DisplayMaps {
  chapters: Map<string, ChapterDetail>;
  subjects: Map<string, SubjectDetail>;
  standards: Map<string, StandardDetail>;
  mediums: Map<string, string>;
  topics: Map<string, string>;
  questionTypes: Map<string, string>;
  difficultyLevels: Map<string, string>;
  bloomLevels: Map<string, string>;
  linkedByGroupId: Map<string, LinkedTranslationSummary[]>;
}

interface WriteReferenceInput {
  chapterId: string;
  topicId?: string | null;
  questionTypeId: string;
  difficultyLevelId: string;
  bloomLevelId?: string | null;
}

interface ResolvedReferences {
  chapterId: Types.ObjectId;
  topicId: Types.ObjectId | null;
  questionTypeId: Types.ObjectId;
  difficultyLevelId: Types.ObjectId;
  bloomLevelId: Types.ObjectId | null;
}

export interface QuestionProvenanceOptions {
  generationSource?: QuestionGenerationSource;
  aiBatchId?: Types.ObjectId | null;
  primaryTranslationStatus?: TranslationStatus;
}

@Injectable()
export class QuestionsService {
  constructor(
    @InjectModel(Question.name)
    private readonly questionModel: Model<Question>,
    @InjectModel(Chapter.name)
    private readonly chapterModel: Model<Chapter>,
    @InjectModel(Topic.name)
    private readonly topicModel: Model<Topic>,
    @InjectModel(Subject.name)
    private readonly subjectModel: Model<Subject>,
    @InjectModel(Standard.name)
    private readonly standardModel: Model<Standard>,
    @InjectModel(Medium.name)
    private readonly mediumModel: Model<Medium>,
    @InjectModel(QuestionType.name)
    private readonly questionTypeModel: Model<QuestionType>,
    @InjectModel(DifficultyLevel.name)
    private readonly difficultyLevelModel: Model<DifficultyLevel>,
    @InjectModel(BloomLevel.name)
    private readonly bloomLevelModel: Model<BloomLevel>,
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    private readonly translationService: QuestionTranslationService,
    private readonly crossMediumMapper: CrossMediumMapperService,
    private readonly storageAdapter: StorageAdapterService,
  ) {}

  async uploadFigure(
    auth: AuthIdentity,
    file:
      { originalname?: string; mimetype?: string; buffer?: Buffer } | undefined,
  ): Promise<{ figureUrl: string }> {
    const tenantId = this.tenantScope(auth);

    if (!file?.buffer || file.buffer.length === 0) {
      throw new BadRequestException(
        'Please select a diagram image or SVG file.',
      );
    }

    const mime = (file.mimetype ?? '').toLowerCase();
    const ext = resolveFigureExtension(mime, file.originalname ?? '');

    if (!ext) {
      throw new BadRequestException(
        'Only PNG, JPG, WEBP, or SVG diagram files are supported.',
      );
    }

    let payloadBuffer = file.buffer;

    if (ext === 'svg') {
      const sanitized = sanitizeFigureSvg(file.buffer.toString('utf8'));

      if (!sanitized) {
        throw new BadRequestException('Invalid or unsafe SVG diagram file.');
      }

      payloadBuffer = Buffer.from(sanitized, 'utf8');
    }

    const tenantStr = tenantId.toString();
    const fileName = `${randomUUID()}.${ext}`;
    const relativeKey = `figures/${tenantStr}/${fileName}`;
    const contentType = ext === 'svg' ? 'image/svg+xml' : mimeForFigureExt(ext);

    await this.storageAdapter.putObject(
      tenantId,
      relativeKey,
      payloadBuffer,
      contentType,
    );

    return {
      figureUrl: `/api/questions/figures/${tenantStr}/${fileName}`,
    };
  }

  async readFigure(
    tenantIdStr: string,
    fileName: string,
  ): Promise<{ buffer: Buffer; contentType: string; isSvg: boolean }> {
    if (
      !Types.ObjectId.isValid(tenantIdStr) ||
      !/^[0-9a-f-]{36}\.(png|jpg|jpeg|webp|svg)$/i.test(fileName)
    ) {
      throw new NotFoundException('Question diagram was not found.');
    }

    const tenantId = new Types.ObjectId(tenantIdStr);
    const relativeKey = `figures/${tenantIdStr}/${fileName}`;
    const result = await this.storageAdapter.readByRelativeKey(
      tenantId,
      relativeKey,
    );
    const ext = fileName.split('.').pop()?.toLowerCase() ?? 'png';

    return {
      buffer: result.buffer,
      contentType: mimeForFigureExt(ext),
      isSvg: ext === 'svg',
    };
  }

  async list(
    auth: AuthIdentity,
    query: ListQuestionsQueryDto,
  ): Promise<QuestionsPage> {
    const tenantId = this.tenantScope(auth);
    const filter: QueryFilter<Question> = { tenantId };

    if (!query.includeDeleted) {
      filter.deletedAt = null;
    }

    if (query.status) {
      filter.status = query.status;
    }

    if (query.language) {
      filter.language = query.language;
    }

    if (query.generationSource) {
      filter.generationSource = query.generationSource;
    }

    if (query.translationState && query.translationState !== 'all') {
      await this.applyTranslationStateFilter(
        tenantId,
        filter,
        query.translationState,
      );
    }

    if (query.questionTypeId) {
      filter.questionTypeId = new Types.ObjectId(query.questionTypeId);
    }

    if (query.difficultyLevelId) {
      filter.difficultyLevelId = new Types.ObjectId(query.difficultyLevelId);
    }

    if (query.bloomLevelId) {
      filter.bloomLevelId = new Types.ObjectId(query.bloomLevelId);
    }

    const chapterIds = await this.resolveChapterFilter(tenantId, query);

    if (chapterIds !== null) {
      filter.chapterId = { $in: chapterIds };
    }

    if (query.search) {
      const pattern = new RegExp(escapeRegex(query.search), 'i');

      filter.$or = [
        { text: pattern },
        { answer: pattern },
        { source: pattern },
        { tags: pattern },
      ];
    }

    const sort: Record<string, 1 | -1> = {
      [query.sort]: query.dir === 'asc' ? 1 : -1,
      _id: 1,
    };

    const [questions, total, summary] = await Promise.all([
      this.questionModel
        .find(filter)
        .sort(sort)
        .skip((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .exec(),
      this.questionModel.countDocuments(filter).exec(),
      this.buildSummary(tenantId),
    ]);
    const maps = await this.loadDisplayMaps(tenantId, questions);

    return {
      items: questions.map((question) => this.toListItem(question, maps)),
      total,
      page: query.page,
      pageSize: query.pageSize,
      summary,
    };
  }

  async get(auth: AuthIdentity, id: string): Promise<QuestionRecord> {
    const tenantId = this.tenantScope(auth);
    const question = await this.findQuestion(tenantId, id);

    return this.recordFor(tenantId, question);
  }

  async mapTarget(
    auth: AuthIdentity,
    query: MapTargetQueryDto,
  ): Promise<CrossMediumTargetMapping> {
    const tenantId = this.tenantScope(auth);

    return this.crossMediumMapper.mapChapterAndTopic(
      tenantId,
      query.targetLanguage,
      query.chapterId,
      query.topicId ?? null,
    );
  }

  async translateDraft(
    auth: AuthIdentity,
    dto: TranslateQuestionDraftDto,
  ): Promise<TranslateQuestionDraftResult> {
    const tenantId = this.tenantScope(auth);
    const normalized = normalizeQuestionOptions(dto.options ?? []);

    if (normalized.errors.length > 0) {
      throw new BadRequestException(normalized.errors[0]);
    }

    let sourceLanguage = dto.sourceLanguage;

    if (
      !sourceLanguage &&
      dto.chapterId &&
      Types.ObjectId.isValid(dto.chapterId)
    ) {
      sourceLanguage = await this.languageForChapter(
        tenantId,
        new Types.ObjectId(dto.chapterId),
      );
    }

    if (!sourceLanguage) {
      sourceLanguage = dto.targetLanguage === 'gu' ? 'en' : 'gu';
    }

    const [translated, targetMapping] = await Promise.all([
      this.translationService.translateQuestion({
        sourceLanguage,
        targetLanguage: dto.targetLanguage,
        text: dto.text,
        options: normalized.value,
        answer: dto.answer?.trim() ?? '',
        explanation: dto.explanation?.trim() ?? '',
      }),
      this.crossMediumMapper.mapChapterAndTopic(
        tenantId,
        dto.targetLanguage,
        dto.chapterId ?? null,
        dto.topicId ?? null,
      ),
    ]);

    return {
      ...translated,
      targetMapping,
    };
  }

  async create(
    auth: AuthIdentity,
    dto: CreateQuestionDto,
    provenance?: QuestionProvenanceOptions,
  ): Promise<QuestionRecord> {
    const tenantId = this.tenantScope(auth);
    const refs = await this.resolveWriteReferences(tenantId, dto);
    const language = await this.languageForChapter(tenantId, refs.chapterId);
    const { value: options, errors } = normalizeQuestionOptions(
      dto.options ?? [],
    );

    if (errors.length > 0) {
      throw new BadRequestException(errors[0]);
    }

    const answer = dto.answer?.trim() ?? '';
    const status = dto.status ?? 'active';

    this.ensureAnswerKey(status, answer, options);

    const actorId = this.actorId(auth);
    const question = await this.questionModel.create({
      tenantId,
      ...refs,
      text: dto.text,
      options,
      answer,
      explanation: dto.explanation?.trim() ?? '',
      source: dto.source?.trim() ?? '',
      tags: normalizeQuestionTags(dto.tags ?? []),
      figureUrl: normalizeFigureUrl(dto.figureUrl),
      figureSvg: sanitizeFigureSvg(dto.figureSvg),
      status,
      language,
      translationGroupId: null,
      translatedFromId: null,
      translationStatus: provenance?.primaryTranslationStatus ?? 'original',
      generationSource: provenance?.generationSource ?? 'manual',
      aiBatchId: provenance?.aiBatchId ?? null,
      createdBy: actorId,
      updatedBy: actorId,
      deletedAt: null,
    });

    return this.recordFor(tenantId, question);
  }

  async createBilingual(
    auth: AuthIdentity,
    dto: CreateBilingualQuestionDto,
    provenance?: QuestionProvenanceOptions,
  ): Promise<BilingualQuestionResult> {
    const tenantId = this.tenantScope(auth);
    const actorId = this.actorId(auth);
    const [primaryRefs, secondaryRefs] = await Promise.all([
      this.resolveWriteReferences(tenantId, dto.primary),
      this.resolveWriteReferences(tenantId, dto.secondary),
    ]);
    const [primaryLanguage, secondaryLanguage] = await Promise.all([
      this.languageForChapter(tenantId, primaryRefs.chapterId),
      this.languageForChapter(tenantId, secondaryRefs.chapterId),
    ]);

    if (primaryLanguage === secondaryLanguage) {
      throw new BadRequestException(
        'Primary and secondary questions must belong to different medium languages.',
      );
    }

    const primaryNormalized = normalizeQuestionOptions(
      dto.primary.options ?? [],
    );

    if (primaryNormalized.errors.length > 0) {
      throw new BadRequestException(primaryNormalized.errors[0]);
    }

    const secondaryNormalized = normalizeQuestionOptions(
      dto.secondary.options ?? [],
    );

    if (secondaryNormalized.errors.length > 0) {
      throw new BadRequestException(secondaryNormalized.errors[0]);
    }

    const primaryAnswer = dto.primary.answer?.trim() ?? '';
    const secondaryAnswer = dto.secondary.answer?.trim() ?? '';
    const primaryStatus = dto.primary.status ?? 'active';
    const secondaryStatus = dto.secondary.status ?? 'inactive';

    this.ensureAnswerKey(primaryStatus, primaryAnswer, primaryNormalized.value);
    this.ensureAnswerKey(
      secondaryStatus,
      secondaryAnswer,
      secondaryNormalized.value,
    );

    const translationGroupId = new Types.ObjectId();

    const primaryFigureUrl = normalizeFigureUrl(dto.primary.figureUrl);
    const primaryFigureSvg = sanitizeFigureSvg(dto.primary.figureSvg);
    const secondaryFigureUrl =
      normalizeFigureUrl(dto.secondary.figureUrl) ?? primaryFigureUrl;
    const secondaryFigureSvg =
      sanitizeFigureSvg(dto.secondary.figureSvg) ?? primaryFigureSvg;

    const primary = await this.questionModel.create({
      tenantId,
      ...primaryRefs,
      text: dto.primary.text,
      options: primaryNormalized.value,
      answer: primaryAnswer,
      explanation: dto.primary.explanation?.trim() ?? '',
      source: dto.primary.source?.trim() ?? '',
      tags: normalizeQuestionTags(dto.primary.tags ?? []),
      figureUrl: primaryFigureUrl,
      figureSvg: primaryFigureSvg,
      status: primaryStatus,
      language: primaryLanguage,
      translationGroupId,
      translatedFromId: null,
      translationStatus: provenance?.primaryTranslationStatus ?? 'original',
      generationSource: provenance?.generationSource ?? 'manual',
      aiBatchId: provenance?.aiBatchId ?? null,
      createdBy: actorId,
      updatedBy: actorId,
      deletedAt: null,
    });

    const secondary = await this.questionModel.create({
      tenantId,
      ...secondaryRefs,
      text: dto.secondary.text,
      options: secondaryNormalized.value,
      answer: secondaryAnswer,
      explanation: dto.secondary.explanation?.trim() ?? '',
      source: dto.secondary.source?.trim() ?? dto.primary.source?.trim() ?? '',
      tags: normalizeQuestionTags(dto.secondary.tags ?? dto.primary.tags ?? []),
      figureUrl: secondaryFigureUrl,
      figureSvg: secondaryFigureSvg,
      status: secondaryStatus,
      language: secondaryLanguage,
      translationGroupId,
      translatedFromId: primary._id,
      translationStatus: dto.secondaryTranslationStatus ?? 'verified',
      generationSource: provenance?.generationSource ?? 'manual',
      aiBatchId: provenance?.aiBatchId ?? null,
      createdBy: actorId,
      updatedBy: actorId,
      deletedAt: null,
    });

    const [primaryRecord, secondaryRecord] = await Promise.all([
      this.recordFor(tenantId, primary),
      this.recordFor(tenantId, secondary),
    ]);

    return {
      primary: primaryRecord,
      secondary: secondaryRecord,
      translationGroupId: translationGroupId.toString(),
    };
  }

  async generateTranslation(
    auth: AuthIdentity,
    id: string,
    dto: GenerateTranslationDto,
  ): Promise<QuestionRecord> {
    const tenantId = this.tenantScope(auth);
    const source = await this.findQuestion(tenantId, id);
    const sourceLanguage: QuestionLanguage =
      source.language ??
      (await this.languageForChapter(tenantId, source.chapterId));
    const targetLanguage: QuestionLanguage =
      dto.targetLanguage ?? (sourceLanguage === 'en' ? 'gu' : 'en');

    if (targetLanguage === sourceLanguage) {
      throw new BadRequestException(
        'Target translation language must be different from the source question language.',
      );
    }

    if (source.translationGroupId) {
      const existingSibling = await this.questionModel
        .exists({
          tenantId,
          translationGroupId: source.translationGroupId,
          language: targetLanguage,
          deletedAt: null,
        })
        .exec();

      if (existingSibling) {
        throw new ConflictException(
          `A ${targetLanguage === 'gu' ? 'Gujarati' : 'English'} translation already exists for this question.`,
        );
      }
    }

    let targetChapterId: Types.ObjectId;
    let targetTopicId: Types.ObjectId | null = null;

    if (dto.targetChapterId) {
      const chapter = await this.findActiveChapter(
        tenantId,
        dto.targetChapterId,
      );

      targetChapterId = chapter._id;
      const chapterLang = await this.languageForChapter(
        tenantId,
        targetChapterId,
      );

      if (chapterLang !== targetLanguage) {
        throw new BadRequestException(
          'Selected target chapter does not belong to the target language medium.',
        );
      }

      targetTopicId = await this.resolveTopicId(
        tenantId,
        dto.targetTopicId,
        targetChapterId,
      );
    } else {
      const mapping = await this.crossMediumMapper.mapChapterAndTopic(
        tenantId,
        targetLanguage,
        source.chapterId.toString(),
        source.topicId?.toString() ?? null,
      );

      if (!mapping.chapterId) {
        throw new BadRequestException(
          'No matching active chapter found for the target medium. Link equivalent chapters in Masters or select a target chapter manually.',
        );
      }

      targetChapterId = new Types.ObjectId(mapping.chapterId);
      targetTopicId = mapping.topicId
        ? new Types.ObjectId(mapping.topicId)
        : null;
    }

    const sourceOptions = optionsOf(source);
    let targetText: string;
    let targetOptions: QuestionOptionValue[];
    let targetAnswer: string;
    let targetExplanation: string;
    let translationStatus: TranslationStatus;

    if (dto.text !== undefined) {
      const normalized = normalizeQuestionOptions(dto.options ?? sourceOptions);

      if (normalized.errors.length > 0) {
        throw new BadRequestException(normalized.errors[0]);
      }

      targetText = dto.text;
      targetOptions = normalized.value;
      targetAnswer = dto.answer?.trim() ?? '';
      targetExplanation = dto.explanation?.trim() ?? '';
      translationStatus = dto.translationStatus ?? 'verified';
    } else {
      const translated = await this.translationService.translateQuestion({
        sourceLanguage,
        targetLanguage,
        text: source.text,
        options: sourceOptions,
        answer: source.answer,
        explanation: source.explanation,
      });

      targetText = translated.text;
      targetOptions = translated.options;
      targetAnswer = translated.answer;
      targetExplanation = translated.explanation;
      translationStatus = dto.translationStatus ?? 'ai_draft';
    }

    const status = dto.status ?? 'inactive';

    this.ensureAnswerKey(status, targetAnswer, targetOptions);

    const translationGroupId =
      source.translationGroupId ?? new Types.ObjectId();

    if (!source.translationGroupId) {
      await this.questionModel
        .updateOne({ _id: source._id }, { $set: { translationGroupId } })
        .exec();
    }

    const actorId = this.actorId(auth);
    const created = await this.questionModel.create({
      tenantId,
      chapterId: targetChapterId,
      topicId: targetTopicId,
      questionTypeId: source.questionTypeId,
      difficultyLevelId: source.difficultyLevelId,
      bloomLevelId: source.bloomLevelId,
      text: targetText,
      options: targetOptions,
      answer: targetAnswer,
      explanation: targetExplanation,
      source: source.source,
      tags: [...source.tags],
      figureUrl: source.figureUrl ?? null,
      figureSvg: source.figureSvg ?? null,
      status,
      language: targetLanguage,
      translationGroupId,
      translatedFromId: source._id,
      translationStatus,
      createdBy: actorId,
      updatedBy: actorId,
      deletedAt: null,
    });

    return this.recordFor(tenantId, created);
  }

  async bulkTranslate(
    auth: AuthIdentity,
    dto: BulkTranslateQuestionsDto,
  ): Promise<BulkTranslateQuestionsResult> {
    const tenantId = this.tenantScope(auth);
    const uniqueQuestionIds = [
      ...new Set(dto.questionIds.map((id) => id.trim())),
    ];
    let createdCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const createdIds: string[] = [];
    const errors: Array<{ id: string; message: string }> = [];

    for (const id of uniqueQuestionIds) {
      try {
        const source = await this.findQuestion(tenantId, id);
        const sourceLang: QuestionLanguage =
          source.language ??
          (await this.languageForChapter(tenantId, source.chapterId));

        if (sourceLang === dto.targetLanguage) {
          skippedCount += 1;
          continue;
        }

        if (source.translationGroupId) {
          const exists = await this.questionModel
            .exists({
              tenantId,
              translationGroupId: source.translationGroupId,
              language: dto.targetLanguage,
              deletedAt: null,
            })
            .exec();

          if (exists) {
            skippedCount += 1;
            continue;
          }
        }

        const created = await this.generateTranslation(auth, id, {
          targetLanguage: dto.targetLanguage,
          status: dto.status ?? 'inactive',
        });

        createdCount += 1;
        createdIds.push(created.id);
      } catch (error: unknown) {
        failedCount += 1;
        errors.push({
          id,
          message:
            error instanceof Error
              ? error.message
              : 'Failed to generate translation.',
        });
      }
    }

    return {
      createdCount,
      skippedCount,
      failedCount,
      createdIds,
      errors,
    };
  }

  async update(
    auth: AuthIdentity,
    id: string,
    dto: UpdateQuestionDto,
  ): Promise<QuestionRecord> {
    const tenantId = this.tenantScope(auth);
    const question = await this.findQuestion(tenantId, id);
    const updates: Record<string, unknown> = {};
    let chapterId = question.chapterId;
    let topicId = question.topicId;
    let chapterChanged = false;

    if (
      dto.chapterId !== undefined &&
      dto.chapterId !== question.chapterId.toString()
    ) {
      const chapter = await this.findActiveChapter(tenantId, dto.chapterId);

      chapterId = chapter._id;
      chapterChanged = true;
      updates['chapterId'] = chapter._id;
      updates['language'] = await this.languageForChapter(
        tenantId,
        chapter._id,
      );
    }

    if (dto.topicId !== undefined) {
      const currentTopicId = question.topicId?.toString() ?? null;

      if (dto.topicId === null) {
        if (currentTopicId !== null) {
          topicId = null;
          updates['topicId'] = null;
        }
      } else if (chapterChanged || dto.topicId !== currentTopicId) {
        topicId = await this.findActiveTopic(tenantId, dto.topicId, chapterId);
        updates['topicId'] = topicId;
      }
    } else if (chapterChanged) {
      topicId = null;
      updates['topicId'] = null;
    }

    if (
      dto.questionTypeId !== undefined &&
      dto.questionTypeId !== question.questionTypeId.toString()
    ) {
      updates['questionTypeId'] = await this.findActiveQuestionType(
        tenantId,
        dto.questionTypeId,
      );
    }

    if (
      dto.difficultyLevelId !== undefined &&
      dto.difficultyLevelId !== question.difficultyLevelId.toString()
    ) {
      updates['difficultyLevelId'] = await this.findActiveDifficultyLevel(
        tenantId,
        dto.difficultyLevelId,
      );
    }

    if (dto.bloomLevelId !== undefined) {
      const currentBloomId = question.bloomLevelId?.toString() ?? null;

      if (dto.bloomLevelId === null) {
        if (currentBloomId !== null) {
          updates['bloomLevelId'] = null;
        }
      } else if (dto.bloomLevelId !== currentBloomId) {
        updates['bloomLevelId'] = await this.findActiveBloomLevel(
          tenantId,
          dto.bloomLevelId,
        );
      }
    }

    if (dto.text !== undefined) {
      updates['text'] = dto.text;
    }

    let options = optionsOf(question);
    let optionsChanged = false;

    if (dto.options !== undefined) {
      const normalized = normalizeQuestionOptions(dto.options);

      if (normalized.errors.length > 0) {
        throw new BadRequestException(normalized.errors[0]);
      }

      options = normalized.value;
      optionsChanged = true;
    }

    if (optionsChanged) {
      updates['options'] = options;
    }

    if (dto.answer !== undefined) {
      updates['answer'] = dto.answer;
    }

    if (dto.explanation !== undefined) {
      updates['explanation'] = dto.explanation;
    }

    if (dto.source !== undefined) {
      updates['source'] = dto.source;
    }

    if (dto.tags !== undefined) {
      updates['tags'] = normalizeQuestionTags(dto.tags);
    }

    if (dto.figureUrl !== undefined) {
      updates['figureUrl'] = normalizeFigureUrl(dto.figureUrl);
    }

    if (dto.figureSvg !== undefined) {
      updates['figureSvg'] = sanitizeFigureSvg(dto.figureSvg);
    }

    const status = dto.status ?? question.status;
    const answer = dto.answer !== undefined ? dto.answer : question.answer;

    if (dto.status !== undefined) {
      updates['status'] = dto.status;
    }

    this.ensureAnswerKey(status, answer, options);

    const contentEdited =
      dto.text !== undefined ||
      optionsChanged ||
      dto.answer !== undefined ||
      dto.explanation !== undefined ||
      dto.figureUrl !== undefined ||
      dto.figureSvg !== undefined;

    if (question.translationStatus === 'ai_draft' && contentEdited) {
      updates['translationStatus'] = 'verified';
    }

    if (Object.keys(updates).length === 0) {
      return this.recordFor(tenantId, question);
    }

    const actorId = this.actorId(auth);

    updates['updatedBy'] = actorId;

    const updated = await this.questionModel
      .findByIdAndUpdate(
        question._id,
        { $set: updates },
        { returnDocument: 'after', runValidators: true },
      )
      .exec();

    if (!updated) {
      throw new NotFoundException('Question not found.');
    }

    await this.syncLinkedQuestions(
      tenantId,
      actorId,
      updated,
      dto,
      options,
      optionsChanged,
    );

    return this.recordFor(tenantId, updated);
  }

  async remove(auth: AuthIdentity, id: string): Promise<void> {
    const tenantId = this.tenantScope(auth);
    const question = await this.findQuestion(tenantId, id);

    await this.questionModel
      .updateOne(
        { _id: question._id },
        {
          $set: {
            deletedAt: new Date(),
            updatedBy: this.actorId(auth),
          },
        },
      )
      .exec();
  }

  async restore(auth: AuthIdentity, id: string): Promise<QuestionRecord> {
    const tenantId = this.tenantScope(auth);
    const question = await this.findDeletedQuestion(tenantId, id);
    const updated = await this.questionModel
      .findByIdAndUpdate(
        question._id,
        {
          $set: {
            deletedAt: null,
            updatedBy: this.actorId(auth),
          },
        },
        { returnDocument: 'after' },
      )
      .exec();

    if (!updated) {
      throw new NotFoundException('Question not found.');
    }

    return this.recordFor(tenantId, updated);
  }

  private tenantScope(auth: AuthIdentity): Types.ObjectId {
    if (!auth.tenantId || !Types.ObjectId.isValid(auth.tenantId)) {
      throw new UnauthorizedException('Tenant context missing.');
    }

    return new Types.ObjectId(auth.tenantId);
  }

  private actorId(auth: AuthIdentity): Types.ObjectId | null {
    return Types.ObjectId.isValid(auth.id) ? new Types.ObjectId(auth.id) : null;
  }

  private async findQuestion(
    tenantId: Types.ObjectId,
    id: string,
  ): Promise<QuestionDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Question not found.');
    }

    const question = await this.questionModel
      .findOne({ _id: id, tenantId, deletedAt: null })
      .exec();

    if (!question) {
      throw new NotFoundException('Question not found.');
    }

    return question;
  }

  private async findDeletedQuestion(
    tenantId: Types.ObjectId,
    id: string,
  ): Promise<QuestionDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Question not found.');
    }

    const question = await this.questionModel
      .findOne({ _id: id, tenantId, deletedAt: { $ne: null } })
      .exec();

    if (!question) {
      throw new NotFoundException('Question not found.');
    }

    return question;
  }

  private async resolveWriteReferences(
    tenantId: Types.ObjectId,
    input: WriteReferenceInput,
  ): Promise<ResolvedReferences> {
    const chapter = await this.findActiveChapter(tenantId, input.chapterId);
    const topicId = await this.resolveTopicId(
      tenantId,
      input.topicId,
      chapter._id,
    );
    const questionTypeId = await this.findActiveQuestionType(
      tenantId,
      input.questionTypeId,
    );
    const difficultyLevelId = await this.findActiveDifficultyLevel(
      tenantId,
      input.difficultyLevelId,
    );
    const bloomLevelId = input.bloomLevelId
      ? await this.findActiveBloomLevel(tenantId, input.bloomLevelId)
      : null;

    return {
      chapterId: chapter._id,
      topicId,
      questionTypeId,
      difficultyLevelId,
      bloomLevelId,
    };
  }

  private async resolveTopicId(
    tenantId: Types.ObjectId,
    topicId: string | null | undefined,
    chapterId: Types.ObjectId,
  ): Promise<Types.ObjectId | null> {
    if (!topicId) {
      return null;
    }

    return this.findActiveTopic(tenantId, topicId, chapterId);
  }

  private async findActiveChapter(
    tenantId: Types.ObjectId,
    id: string,
  ): Promise<{ _id: Types.ObjectId }> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Chapter not found or inactive.');
    }

    const chapter = await this.chapterModel
      .findOne({
        _id: id,
        tenantId,
        deletedAt: null,
        status: 'active',
      })
      .select('_id')
      .exec();

    if (!chapter) {
      throw new NotFoundException('Chapter not found or inactive.');
    }

    return chapter;
  }

  private async findActiveTopic(
    tenantId: Types.ObjectId,
    id: string,
    chapterId: Types.ObjectId,
  ): Promise<Types.ObjectId> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException(
        'Topic not found in this chapter or inactive.',
      );
    }

    const topic = await this.topicModel
      .findOne({
        _id: id,
        tenantId,
        chapterId,
        deletedAt: null,
        status: 'active',
      })
      .select('_id')
      .exec();

    if (!topic) {
      throw new NotFoundException(
        'Topic not found in this chapter or inactive.',
      );
    }

    return topic._id;
  }

  private async findActiveQuestionType(
    tenantId: Types.ObjectId,
    id: string,
  ): Promise<Types.ObjectId> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Question type not found or inactive.');
    }

    const questionType = await this.questionTypeModel
      .findOne({
        _id: id,
        tenantId,
        deletedAt: null,
        status: 'active',
      })
      .select('_id')
      .exec();

    if (!questionType) {
      throw new NotFoundException('Question type not found or inactive.');
    }

    return questionType._id;
  }

  private async findActiveDifficultyLevel(
    tenantId: Types.ObjectId,
    id: string,
  ): Promise<Types.ObjectId> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Difficulty level not found or inactive.');
    }

    const difficulty = await this.difficultyLevelModel
      .findOne({
        _id: id,
        tenantId,
        deletedAt: null,
        status: 'active',
      })
      .select('_id')
      .exec();

    if (!difficulty) {
      throw new NotFoundException('Difficulty level not found or inactive.');
    }

    return difficulty._id;
  }

  private async findActiveBloomLevel(
    tenantId: Types.ObjectId,
    id: string,
  ): Promise<Types.ObjectId> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Bloom level not found or inactive.');
    }

    const bloomLevel = await this.bloomLevelModel
      .findOne({
        _id: id,
        tenantId,
        deletedAt: null,
        status: 'active',
      })
      .select('_id')
      .exec();

    if (!bloomLevel) {
      throw new NotFoundException('Bloom level not found or inactive.');
    }

    return bloomLevel._id;
  }

  private ensureAnswerKey(
    status: QuestionStatus,
    answer: string,
    options: readonly QuestionOptionValue[],
  ): void {
    if (status === 'active' && !hasQuestionAnswer(answer, options)) {
      throw new BadRequestException(
        'Add an answer or mark a correct option for an active question.',
      );
    }
  }

  private async resolveChapterFilter(
    tenantId: Types.ObjectId,
    query: ListQuestionsQueryDto,
  ): Promise<Types.ObjectId[] | null> {
    let chapterId = query.chapterId
      ? new Types.ObjectId(query.chapterId)
      : null;
    let subjectId = query.subjectId
      ? new Types.ObjectId(query.subjectId)
      : null;
    let standardId = query.standardId
      ? new Types.ObjectId(query.standardId)
      : null;
    let mediumId = query.mediumId ? new Types.ObjectId(query.mediumId) : null;

    if (query.topicId) {
      const topic = await this.topicModel
        .findOne({
          _id: query.topicId,
          tenantId,
          deletedAt: null,
        })
        .select('chapterId')
        .exec();

      if (!topic) {
        return [];
      }

      if (chapterId && !chapterId.equals(topic.chapterId)) {
        return [];
      }

      chapterId = topic.chapterId;
    }

    if (chapterId) {
      const chapter = await this.chapterModel
        .findOne({ _id: chapterId, tenantId, deletedAt: null })
        .select('subjectId')
        .exec();

      if (!chapter) {
        return [];
      }

      if (subjectId && !subjectId.equals(chapter.subjectId)) {
        return [];
      }

      subjectId = chapter.subjectId;
    }

    if (subjectId) {
      const subject = await this.subjectModel
        .findOne({ _id: subjectId, tenantId, deletedAt: null })
        .select('standardId')
        .exec();

      if (!subject) {
        return [];
      }

      if (standardId && !standardId.equals(subject.standardId)) {
        return [];
      }

      standardId = subject.standardId;
    }

    if (standardId) {
      const standard = await this.standardModel
        .findOne({ _id: standardId, tenantId, deletedAt: null })
        .select('mediumId')
        .exec();

      if (!standard) {
        return [];
      }

      if (mediumId && !mediumId.equals(standard.mediumId)) {
        return [];
      }

      mediumId = standard.mediumId;
    }

    if (chapterId) {
      return [chapterId];
    }

    if (subjectId) {
      return this.chapterIdsForSubject(tenantId, subjectId);
    }

    if (standardId) {
      return this.chapterIdsForStandard(tenantId, standardId);
    }

    if (mediumId) {
      return this.chapterIdsForMedium(tenantId, mediumId);
    }

    return null;
  }

  private async chapterIdsForSubject(
    tenantId: Types.ObjectId,
    subjectId: Types.ObjectId,
  ): Promise<Types.ObjectId[]> {
    return this.chapterModel
      .find({ tenantId, subjectId, deletedAt: null })
      .distinct('_id')
      .exec();
  }

  private async chapterIdsForStandard(
    tenantId: Types.ObjectId,
    standardId: Types.ObjectId,
  ): Promise<Types.ObjectId[]> {
    const subjectIds = await this.subjectModel
      .find({ tenantId, standardId, deletedAt: null })
      .distinct('_id')
      .exec();

    if (subjectIds.length === 0) {
      return [];
    }

    return this.chapterModel
      .find({ tenantId, subjectId: { $in: subjectIds }, deletedAt: null })
      .distinct('_id')
      .exec();
  }

  private async chapterIdsForMedium(
    tenantId: Types.ObjectId,
    mediumId: Types.ObjectId,
  ): Promise<Types.ObjectId[]> {
    const standardIds = await this.standardModel
      .find({ tenantId, mediumId, deletedAt: null })
      .distinct('_id')
      .exec();

    if (standardIds.length === 0) {
      return [];
    }

    const subjectIds = await this.subjectModel
      .find({ tenantId, standardId: { $in: standardIds }, deletedAt: null })
      .distinct('_id')
      .exec();

    if (subjectIds.length === 0) {
      return [];
    }

    return this.chapterModel
      .find({ tenantId, subjectId: { $in: subjectIds }, deletedAt: null })
      .distinct('_id')
      .exec();
  }

  private async buildSummary(
    tenantId: Types.ObjectId,
  ): Promise<QuestionsSummary> {
    const rows = await this.questionModel
      .aggregate<{
        _id: 'active' | 'inactive' | 'deleted';
        count: number;
      }>([
        { $match: { tenantId } },
        {
          $group: {
            _id: {
              $cond: [{ $eq: ['$deletedAt', null] }, '$status', 'deleted'],
            },
            count: { $sum: 1 },
          },
        },
      ])
      .exec();

    const summary: QuestionsSummary = {
      total: 0,
      active: 0,
      inactive: 0,
      deleted: 0,
    };

    for (const row of rows) {
      summary[row._id] += row.count;

      if (row._id !== 'deleted') {
        summary.total += row.count;
      }
    }

    return summary;
  }

  private async recordFor(
    tenantId: Types.ObjectId,
    question: QuestionDocument,
  ): Promise<QuestionRecord> {
    const [maps, userNames] = await Promise.all([
      this.loadDisplayMaps(tenantId, [question]),
      this.userNames(
        tenantId,
        [question.createdBy, question.updatedBy].filter(
          (id): id is Types.ObjectId => id !== null,
        ),
      ),
    ]);
    const item = this.toListItem(question, maps);
    const createdAt = question.get('createdAt') as Date | undefined;
    const updatedAt = question.get('updatedAt') as Date | undefined;
    const createdById = question.createdBy?.toString() ?? null;
    const updatedById = question.updatedBy?.toString() ?? null;

    return {
      ...item,
      options: optionsOf(question),
      answer: question.answer,
      explanation: question.explanation,
      source: question.source,
      tags: [...question.tags],
      figureUrl: question.figureUrl ?? null,
      figureSvg: question.figureSvg ?? null,
      aiBatchId: question.aiBatchId?.toString() ?? null,
      createdBy: createdById,
      createdByName: createdById ? (userNames.get(createdById) ?? null) : null,
      updatedBy: updatedById,
      updatedByName: updatedById ? (userNames.get(updatedById) ?? null) : null,
      deletedAt: question.deletedAt ? question.deletedAt.toISOString() : null,
      createdAt: (createdAt ?? new Date()).toISOString(),
      updatedAt: (updatedAt ?? createdAt ?? new Date()).toISOString(),
    };
  }

  private async userNames(
    tenantId: Types.ObjectId,
    userIds: Types.ObjectId[],
  ): Promise<Map<string, string>> {
    if (userIds.length === 0) {
      return new Map();
    }

    const users = await this.userModel
      .find({ _id: { $in: uniqueIds(userIds) }, tenantId })
      .select('name')
      .exec();

    return new Map(users.map((user) => [user._id.toString(), user.name]));
  }

  private async loadDisplayMaps(
    tenantId: Types.ObjectId,
    questions: QuestionDocument[],
  ): Promise<DisplayMaps> {
    const groupIds = uniqueIds(
      questions
        .map((q) => q.translationGroupId)
        .filter((id): id is Types.ObjectId => id !== null),
    );
    const siblingDocs =
      groupIds.length > 0
        ? await this.questionModel
            .find({
              tenantId,
              translationGroupId: { $in: groupIds },
              deletedAt: null,
            })
            .select(
              '_id language chapterId status translationStatus translationGroupId',
            )
            .exec()
        : [];

    const chapterIds = [
      ...questions.map((question) => question.chapterId),
      ...siblingDocs.map((sibling) => sibling.chapterId),
    ];
    const chapters = await this.chapterDetails(tenantId, chapterIds);
    const subjectIds = [...chapters.values()].map(
      (chapter) => chapter.subjectId,
    );
    const subjects = await this.subjectDetails(tenantId, subjectIds);
    const standardIds = [...subjects.values()].map(
      (subject) => subject.standardId,
    );
    const standards = await this.standardDetails(tenantId, standardIds);
    const mediumIds = [...standards.values()].map(
      (standard) => standard.mediumId,
    );
    const topicIds = questions
      .map((question) => question.topicId)
      .filter((id): id is Types.ObjectId => id !== null);

    const [mediums, topics, questionTypes, difficultyLevels, bloomLevels] =
      await Promise.all([
        this.mediumNames(tenantId, uniqueIds(mediumIds)),
        this.topicNames(tenantId, uniqueIds(topicIds)),
        this.questionTypeNames(
          tenantId,
          uniqueIds(questions.map((question) => question.questionTypeId)),
        ),
        this.difficultyLevelNames(
          tenantId,
          uniqueIds(questions.map((question) => question.difficultyLevelId)),
        ),
        this.bloomLevelNames(
          tenantId,
          uniqueIds(
            questions
              .map((question) => question.bloomLevelId)
              .filter((id): id is Types.ObjectId => id !== null),
          ),
        ),
      ]);

    const linkedByGroupId = new Map<string, LinkedTranslationSummary[]>();

    for (const sibling of siblingDocs) {
      if (!sibling.translationGroupId) {
        continue;
      }

      const groupKey = sibling.translationGroupId.toString();
      const ch = chapters.get(sibling.chapterId.toString());
      const su = ch ? subjects.get(ch.subjectId.toString()) : undefined;
      const st = su ? standards.get(su.standardId.toString()) : undefined;
      const medId = st?.mediumId.toString() ?? '';

      const entry: LinkedTranslationSummary = {
        id: sibling._id.toString(),
        language: sibling.language ?? 'en',
        mediumId: medId,
        mediumName: mediums.get(medId) ?? 'Unknown',
        chapterName: ch?.name ?? 'Unknown',
        status: sibling.status,
        translationStatus: sibling.translationStatus ?? 'original',
      };
      const list = linkedByGroupId.get(groupKey) ?? [];

      list.push(entry);
      linkedByGroupId.set(groupKey, list);
    }

    return {
      chapters,
      subjects,
      standards,
      mediums,
      topics,
      questionTypes,
      difficultyLevels,
      bloomLevels,
      linkedByGroupId,
    };
  }

  private toListItem(
    question: QuestionDocument,
    maps: DisplayMaps,
  ): QuestionListItem {
    const chapter = maps.chapters.get(question.chapterId.toString());
    const subject = chapter
      ? maps.subjects.get(chapter.subjectId.toString())
      : undefined;
    const standard = subject
      ? maps.standards.get(subject.standardId.toString())
      : undefined;
    const mediumId = standard?.mediumId.toString() ?? '';
    const options = optionsOf(question);
    const createdAt = question.get('createdAt') as Date | undefined;
    const updatedAt = question.get('updatedAt') as Date | undefined;
    const topicId = question.topicId?.toString() ?? null;
    const bloomLevelId = question.bloomLevelId?.toString() ?? null;
    const translationGroupId = question.translationGroupId?.toString() ?? null;
    const selfId = question._id.toString();
    const linkedTranslations = translationGroupId
      ? (maps.linkedByGroupId.get(translationGroupId) ?? []).filter(
          (entry) => entry.id !== selfId,
        )
      : [];

    return {
      id: selfId,
      text: question.text,
      status: question.status,
      language: question.language ?? 'en',
      translationGroupId,
      translatedFromId: question.translatedFromId?.toString() ?? null,
      translationStatus: question.translationStatus ?? 'original',
      generationSource: question.generationSource ?? 'manual',
      linkedTranslations,
      chapterId: question.chapterId.toString(),
      chapterName: chapter?.name ?? 'Unknown',
      subjectId: chapter?.subjectId.toString() ?? '',
      subjectName: subject?.name ?? 'Unknown',
      standardId: subject?.standardId.toString() ?? '',
      standardName: standard?.name ?? 'Unknown',
      mediumId,
      mediumName: maps.mediums.get(mediumId) ?? 'Unknown',
      topicId,
      topicName: topicId ? (maps.topics.get(topicId) ?? 'Unknown') : null,
      questionTypeId: question.questionTypeId.toString(),
      questionTypeName:
        maps.questionTypes.get(question.questionTypeId.toString()) ?? 'Unknown',
      difficultyLevelId: question.difficultyLevelId.toString(),
      difficultyLevelName:
        maps.difficultyLevels.get(question.difficultyLevelId.toString()) ??
        'Unknown',
      bloomLevelId,
      bloomLevelName: bloomLevelId
        ? (maps.bloomLevels.get(bloomLevelId) ?? 'Unknown')
        : null,
      optionCount: options.length,
      hasAnswer: hasQuestionAnswer(question.answer, options),
      hasFigure: Boolean(
        question.figureUrl ||
        question.figureSvg ||
        options.some((opt) => Boolean(opt.figureUrl || opt.figureSvg)),
      ),
      createdAt: (createdAt ?? new Date()).toISOString(),
      updatedAt: (updatedAt ?? createdAt ?? new Date()).toISOString(),
      deletedAt: question.deletedAt ? question.deletedAt.toISOString() : null,
    };
  }

  private async chapterDetails(
    tenantId: Types.ObjectId,
    chapterIds: Types.ObjectId[],
  ): Promise<Map<string, ChapterDetail>> {
    if (chapterIds.length === 0) {
      return new Map();
    }

    const chapters = await this.chapterModel
      .find({ _id: { $in: uniqueIds(chapterIds) }, tenantId })
      .select('name subjectId')
      .exec();

    return new Map(
      chapters.map((chapter) => [
        chapter._id.toString(),
        { name: chapter.name, subjectId: chapter.subjectId },
      ]),
    );
  }

  private async subjectDetails(
    tenantId: Types.ObjectId,
    subjectIds: Types.ObjectId[],
  ): Promise<Map<string, SubjectDetail>> {
    if (subjectIds.length === 0) {
      return new Map();
    }

    const subjects = await this.subjectModel
      .find({ _id: { $in: uniqueIds(subjectIds) }, tenantId })
      .select('name standardId')
      .exec();

    return new Map(
      subjects.map((subject) => [
        subject._id.toString(),
        { name: subject.name, standardId: subject.standardId },
      ]),
    );
  }

  private async standardDetails(
    tenantId: Types.ObjectId,
    standardIds: Types.ObjectId[],
  ): Promise<Map<string, StandardDetail>> {
    if (standardIds.length === 0) {
      return new Map();
    }

    const standards = await this.standardModel
      .find({ _id: { $in: uniqueIds(standardIds) }, tenantId })
      .select('name mediumId')
      .exec();

    return new Map(
      standards.map((standard) => [
        standard._id.toString(),
        { name: standard.name, mediumId: standard.mediumId },
      ]),
    );
  }

  private async mediumNames(
    tenantId: Types.ObjectId,
    ids: Types.ObjectId[],
  ): Promise<Map<string, string>> {
    if (ids.length === 0) {
      return new Map();
    }

    const documents = await this.mediumModel
      .find({ _id: { $in: ids }, tenantId })
      .select('name')
      .exec();

    return new Map(
      documents.map((document) => [document._id.toString(), document.name]),
    );
  }

  private async topicNames(
    tenantId: Types.ObjectId,
    ids: Types.ObjectId[],
  ): Promise<Map<string, string>> {
    if (ids.length === 0) {
      return new Map();
    }

    const documents = await this.topicModel
      .find({ _id: { $in: ids }, tenantId })
      .select('name')
      .exec();

    return new Map(
      documents.map((document) => [document._id.toString(), document.name]),
    );
  }

  private async questionTypeNames(
    tenantId: Types.ObjectId,
    ids: Types.ObjectId[],
  ): Promise<Map<string, string>> {
    if (ids.length === 0) {
      return new Map();
    }

    const documents = await this.questionTypeModel
      .find({ _id: { $in: ids }, tenantId })
      .select('name')
      .exec();

    return new Map(
      documents.map((document) => [document._id.toString(), document.name]),
    );
  }

  private async difficultyLevelNames(
    tenantId: Types.ObjectId,
    ids: Types.ObjectId[],
  ): Promise<Map<string, string>> {
    if (ids.length === 0) {
      return new Map();
    }

    const documents = await this.difficultyLevelModel
      .find({ _id: { $in: ids }, tenantId })
      .select('name')
      .exec();

    return new Map(
      documents.map((document) => [document._id.toString(), document.name]),
    );
  }

  private async bloomLevelNames(
    tenantId: Types.ObjectId,
    ids: Types.ObjectId[],
  ): Promise<Map<string, string>> {
    if (ids.length === 0) {
      return new Map();
    }

    const documents = await this.bloomLevelModel
      .find({ _id: { $in: ids }, tenantId })
      .select('name')
      .exec();

    return new Map(
      documents.map((document) => [document._id.toString(), document.name]),
    );
  }

  private async languageForChapter(
    tenantId: Types.ObjectId,
    chapterId: Types.ObjectId,
  ): Promise<QuestionLanguage> {
    const chapter = await this.chapterModel
      .findOne({ _id: chapterId, tenantId })
      .select('subjectId')
      .exec();
    const subject = chapter
      ? await this.subjectModel
          .findOne({ _id: chapter.subjectId, tenantId })
          .select('standardId')
          .exec()
      : null;
    const standard = subject
      ? await this.standardModel
          .findOne({ _id: subject.standardId, tenantId })
          .select('mediumId')
          .exec()
      : null;
    const medium = standard
      ? await this.mediumModel
          .findOne({ _id: standard.mediumId, tenantId })
          .select('name code')
          .exec()
      : null;

    return medium ? inferLanguageFromMedium(medium.name, medium.code) : 'en';
  }

  private async applyTranslationStateFilter(
    tenantId: Types.ObjectId,
    filter: QueryFilter<Question>,
    state: TranslationStateFilter,
  ): Promise<void> {
    if (state === 'bilingual' || state === 'single') {
      const grouped = await this.questionModel
        .aggregate<{ _id: Types.ObjectId; count: number }>([
          {
            $match: {
              tenantId,
              deletedAt: null,
              translationGroupId: { $ne: null },
            },
          },
          { $group: { _id: '$translationGroupId', count: { $sum: 1 } } },
          { $match: { count: { $gte: 2 } } },
        ])
        .exec();
      const bilingualIds = grouped.map((entry) => entry._id);

      filter.translationGroupId =
        state === 'bilingual' ? { $in: bilingualIds } : { $nin: bilingualIds };
      return;
    }

    const expectedSourceLang: QuestionLanguage =
      state === 'missing_gu' ? 'en' : 'gu';
    const expectedTargetLang: QuestionLanguage =
      state === 'missing_gu' ? 'gu' : 'en';

    const targetGroupIds = await this.questionModel
      .find({
        tenantId,
        deletedAt: null,
        translationGroupId: { $ne: null },
        language: expectedTargetLang,
      })
      .distinct('translationGroupId')
      .exec();

    filter.language = expectedSourceLang;
    filter.translationGroupId = { $nin: targetGroupIds };
  }

  private async syncLinkedQuestions(
    tenantId: Types.ObjectId,
    actorId: Types.ObjectId | null,
    updated: QuestionDocument,
    dto: UpdateQuestionDto,
    options: QuestionOptionValue[],
    optionsChanged: boolean,
  ): Promise<void> {
    if (!updated.translationGroupId) {
      return;
    }

    const siblings = await this.questionModel
      .find({
        tenantId,
        translationGroupId: updated.translationGroupId,
        _id: { $ne: updated._id },
        deletedAt: null,
      })
      .exec();

    for (const sibling of siblings) {
      const siblingUpdates: Record<string, unknown> = {};

      if (dto.questionTypeId !== undefined) {
        siblingUpdates['questionTypeId'] = updated.questionTypeId;
      }

      if (dto.difficultyLevelId !== undefined) {
        siblingUpdates['difficultyLevelId'] = updated.difficultyLevelId;
      }

      if (dto.bloomLevelId !== undefined) {
        siblingUpdates['bloomLevelId'] = updated.bloomLevelId;
      }

      if (dto.source !== undefined) {
        siblingUpdates['source'] = updated.source;
      }

      if (dto.tags !== undefined) {
        siblingUpdates['tags'] = [...updated.tags];
      }

      if (dto.figureUrl !== undefined) {
        siblingUpdates['figureUrl'] = updated.figureUrl ?? null;
      }

      if (dto.figureSvg !== undefined) {
        siblingUpdates['figureSvg'] = updated.figureSvg ?? null;
      }

      let postSyncOptions = optionsOf(sibling);

      if (
        optionsChanged &&
        postSyncOptions.length === options.length &&
        options.length > 0
      ) {
        postSyncOptions = postSyncOptions.map((opt, index) => ({
          ...opt,
          isCorrect: options[index]?.isCorrect ?? opt.isCorrect,
        }));
        siblingUpdates['options'] = postSyncOptions;
      }

      if (dto.status !== undefined) {
        const canActivate =
          dto.status === 'inactive' ||
          hasQuestionAnswer(sibling.answer, postSyncOptions);

        if (canActivate) {
          siblingUpdates['status'] = dto.status;
        }
      }

      if (Object.keys(siblingUpdates).length > 0) {
        siblingUpdates['updatedBy'] = actorId;
        await this.questionModel
          .updateOne({ _id: sibling._id }, { $set: siblingUpdates })
          .exec();
      }
    }
  }
}

function optionsOf(question: QuestionDocument): QuestionOptionValue[] {
  return (question.options as QuestionOption[]).map((option) => ({
    key: option.key,
    text: option.text,
    isCorrect: option.isCorrect,
    figureUrl: option.figureUrl ?? null,
    figureSvg: option.figureSvg ?? null,
  }));
}

function resolveFigureExtension(
  mime: string,
  originalName: string,
): 'png' | 'jpg' | 'webp' | 'svg' | null {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/svg+xml') return 'svg';

  const ext = originalName.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'png') return 'png';
  if (ext === 'jpg' || ext === 'jpeg') return 'jpg';
  if (ext === 'webp') return 'webp';
  if (ext === 'svg') return 'svg';

  return null;
}

function mimeForFigureExt(ext: string): string {
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'svg':
      return 'image/svg+xml';
    default:
      return 'image/png';
  }
}

function uniqueIds(ids: Types.ObjectId[]): Types.ObjectId[] {
  const seen = new Set<string>();

  return ids.filter((id) => {
    const key = id.toString();

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);

    return true;
  });
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
