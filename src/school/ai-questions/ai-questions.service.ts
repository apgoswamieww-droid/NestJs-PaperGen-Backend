import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Types, type Model } from 'mongoose';
import type { AuthIdentity } from '../../auth/auth.types.js';
import {
  AiGenerationBatch,
  type AiGenerationBatchDocument,
  type AiGeneratedDraftItem,
} from '../../schemas/ai-generation-batch.schema.js';
import { BloomLevel } from '../../schemas/bloom-level.schema.js';
import { Chapter } from '../../schemas/chapter.schema.js';
import { DifficultyLevel } from '../../schemas/difficulty-level.schema.js';
import { Medium } from '../../schemas/medium.schema.js';
import { QuestionType } from '../../schemas/question-type.schema.js';
import {
  Question,
  type QuestionLanguage,
  type QuestionStatus,
} from '../../schemas/question.schema.js';
import { Standard } from '../../schemas/standard.schema.js';
import { Subject } from '../../schemas/subject.schema.js';
import { Topic } from '../../schemas/topic.schema.js';
import { inferLanguageFromMedium } from '../shared/bilingual.utils.js';
import {
  normalizeFigureUrl,
  normalizeQuestionOptions,
} from '../questions/question-options.js';
import { sanitizeFigureSvg } from '../questions/figure-svg.sanitizer.js';
import { QuestionsService } from '../questions/questions.service.js';
import type {
  QuestionOptionRecord,
  QuestionRecord,
} from '../questions/questions.types.js';
import { CrossMediumMapperService } from '../questions/translation/cross-medium-mapper.service.js';
import { QuestionTranslationService } from '../questions/translation/question-translation.service.js';
import { TextbookRagService } from '../../textbooks/textbook-rag.service.js';
import type { RetrievedTextbookChunk } from '../../textbooks/textbooks.types.js';
import {
  QUESTION_GENERATOR_PROVIDER,
  type AiDraftTranslationView,
  type AiGeneratedDraftItemView,
  type AiGenerationBatchesPage,
  type AiGenerationBatchRecord,
  type AiGenerationBatchSummary,
  type AiQuestionCountsResponse,
  type QuestionCountBucket,
  type QuestionGeneratorProvider,
  type RagExcerptPromptItem,
  type SaveAiBatchResult,
} from './ai-questions.types.js';
import type {
  GenerateAiQuestionsDto,
  ListAiBatchesQueryDto,
  RegenerateAiItemDto,
  SaveAiBatchDto,
} from './dto/ai-questions.dto.js';
import {
  classifyQuestionFormat,
  findDuplicateWarning,
} from './generation/question-prompt.builder.js';

interface ResolvedCurriculumContext {
  chapterId: Types.ObjectId;
  chapterName: string;
  topicId: Types.ObjectId | null;
  topicName: string | null;
  subjectName: string;
  standardName: string;
  mediumName: string;
  language: QuestionLanguage;
  questionTypeId: Types.ObjectId;
  questionTypeName: string;
  difficultyLevelId: Types.ObjectId;
  difficultyName: string;
  bloomLevelId: Types.ObjectId | null;
  bloomName: string | null;
  targetChapterId: Types.ObjectId | null;
  targetTopicId: Types.ObjectId | null;
}

@Injectable()
export class AiQuestionsService {
  constructor(
    @InjectModel(AiGenerationBatch.name)
    private readonly batchModel: Model<AiGenerationBatch>,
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
    @Inject(QUESTION_GENERATOR_PROVIDER)
    private readonly generatorProvider: QuestionGeneratorProvider,
    private readonly translationService: QuestionTranslationService,
    private readonly crossMediumMapper: CrossMediumMapperService,
    private readonly questionsService: QuestionsService,
    private readonly textbookRagService: TextbookRagService,
  ) {}

  async generate(
    auth: AuthIdentity,
    dto: GenerateAiQuestionsDto,
  ): Promise<AiGenerationBatchRecord> {
    const tenantId = this.tenantScope(auth);
    const context = await this.resolveGenerationContext(tenantId, dto);
    const sourceQuestion = await this.resolveSourceQuestion(
      tenantId,
      dto.mode === 'variation' ? (dto.sourceQuestionId ?? null) : null,
    );
    const ragChunks = await this.loadRagChunks(tenantId, dto, context);
    const ragExcerpts = toRagExcerpts(ragChunks);
    const figureContext = await this.loadFigureVisionContext(
      tenantId,
      dto.mode,
      dto.figureUrl ?? null,
    );
    const existingStems = await this.loadExistingStems(
      tenantId,
      context.chapterId,
    );
    const format = classifyQuestionFormat(context.questionTypeName);
    const startedAt = Date.now();

    const generated = await this.generatorProvider.generateQuestions({
      mode: dto.mode,
      language: context.language,
      mediumName: context.mediumName,
      standardName: context.standardName,
      subjectName: context.subjectName,
      chapterName: context.chapterName,
      topicName: context.topicName,
      questionTypeName: context.questionTypeName,
      format,
      difficultyName: context.difficultyName,
      bloomName: context.bloomName,
      count: dto.count,
      customPrompt: dto.customPrompt?.trim() ?? '',
      contextText: dto.contextText?.trim() ?? '',
      sourceQuestion,
      ragExcerpts,
      avoidStems: existingStems,
      includeDiagrams: Boolean(dto.includeDiagrams),
      figureUrl: figureContext.figureUrl,
      figureImageDataUri: figureContext.imageDataUri,
      figureSvgContext: figureContext.svgText,
    });

    const targetLanguage: QuestionLanguage =
      context.language === 'en' ? 'gu' : 'en';
    const shouldTranslate = Boolean(dto.includeBilingual);

    const draftItems: AiGeneratedDraftItem[] = [];

    for (const draft of generated.questions) {
      let translated: AiDraftTranslationView | null = null;
      const itemFigureUrl = figureContext.figureUrl;
      const itemFigureSvg = sanitizeFigureSvg(draft.figureSvg);

      if (shouldTranslate) {
        const translation = await this.translationService.translateQuestion({
          sourceLanguage: context.language,
          targetLanguage,
          text: draft.text,
          options: draft.options,
          answer: draft.answer,
          explanation: draft.explanation,
        });

        translated = {
          text: translation.text,
          options: translation.options.map((opt, idx) => ({
            ...opt,
            figureUrl: draft.options[idx]?.figureUrl ?? null,
            figureSvg: draft.options[idx]?.figureSvg ?? null,
          })),
          answer: translation.answer,
          explanation: translation.explanation,
          provider: translation.provider,
          model: translation.model,
          figureUrl: itemFigureUrl,
          figureSvg: itemFigureSvg,
        };
      }

      const citation = resolveCitation(draft.sourcePage, ragChunks);

      draftItems.push({
        draftId: randomUUID(),
        text: draft.text,
        options: draft.options,
        answer: draft.answer,
        explanation: draft.explanation,
        tags: draft.tags,
        figureUrl: itemFigureUrl,
        figureSvg: itemFigureSvg,
        duplicateWarning: findDuplicateWarning(draft.text, existingStems),
        sourcePage: citation.sourcePage,
        sourceExcerpt: citation.sourceExcerpt,
        translated,
        status: 'pending',
        savedQuestionId: null,
        savedSecondaryQuestionId: null,
      });
    }

    const durationMs = Math.max(1, Date.now() - startedAt);
    const title = buildBatchTitle(context, draftItems.length);
    const batch = await this.batchModel.create({
      tenantId,
      createdBy: this.actorId(auth),
      title,
      mode: dto.mode,
      language: context.language,
      includeBilingual: shouldTranslate,
      chapterId: context.chapterId,
      topicId: context.topicId,
      targetChapterId: context.targetChapterId,
      targetTopicId: context.targetTopicId,
      questionTypeId: context.questionTypeId,
      difficultyLevelId: context.difficultyLevelId,
      bloomLevelId: context.bloomLevelId,
      count: dto.count,
      customPrompt: dto.customPrompt?.trim() ?? '',
      contextText: dto.contextText?.trim() ?? '',
      sourceQuestionId:
        dto.sourceQuestionId && Types.ObjectId.isValid(dto.sourceQuestionId)
          ? new Types.ObjectId(dto.sourceQuestionId)
          : null,
      textbookId:
        dto.textbookId && Types.ObjectId.isValid(dto.textbookId)
          ? new Types.ObjectId(dto.textbookId)
          : null,
      ragChapterOrder: dto.ragChapterOrder ?? null,
      ragPageStart: dto.ragPageStart ?? null,
      ragPageEnd: dto.ragPageEnd ?? null,
      ragQuery: dto.ragQuery?.trim() ?? '',
      includeDiagrams: Boolean(dto.includeDiagrams),
      figureUrl: figureContext.figureUrl,
      items: draftItems,
      provider: generated.provider,
      model: generated.model,
      durationMs,
      deletedAt: null,
    });

    return this.toBatchRecord(tenantId, batch);
  }

  async regenerateItem(
    auth: AuthIdentity,
    batchId: string,
    draftId: string,
    dto: RegenerateAiItemDto,
  ): Promise<AiGenerationBatchRecord> {
    const tenantId = this.tenantScope(auth);
    const batch = await this.findBatch(tenantId, batchId);
    const itemIndex = batch.items.findIndex((item) => item.draftId === draftId);

    if (itemIndex < 0) {
      throw new NotFoundException('Generated draft item not found.');
    }

    const currentItem = batch.items[itemIndex];

    if (currentItem.status === 'saved') {
      throw new BadRequestException(
        'This draft has already been saved to the question bank.',
      );
    }

    const context = await this.resolveGenerationContext(tenantId, {
      mode: batch.mode,
      chapterId: batch.chapterId.toString(),
      topicId: batch.topicId?.toString() ?? null,
      questionTypeId: batch.questionTypeId.toString(),
      difficultyLevelId: batch.difficultyLevelId.toString(),
      bloomLevelId: batch.bloomLevelId?.toString() ?? null,
      count: batch.count,
      customPrompt: dto.customPrompt ?? batch.customPrompt,
      contextText: batch.contextText,
      sourceQuestionId: batch.sourceQuestionId?.toString() ?? null,
      includeBilingual: dto.includeBilingual ?? batch.includeBilingual,
      targetChapterId: batch.targetChapterId?.toString() ?? null,
      targetTopicId: batch.targetTopicId?.toString() ?? null,
    });

    const existingStems = await this.loadExistingStems(
      tenantId,
      batch.chapterId,
    );
    const batchStems = batch.items.map((item) => item.text);
    const format = classifyQuestionFormat(context.questionTypeName);
    const sourceQuestion = await this.resolveSourceQuestion(
      tenantId,
      batch.mode === 'variation'
        ? (batch.sourceQuestionId?.toString() ?? null)
        : null,
    );
    const ragChunks = await this.loadRagChunks(
      tenantId,
      {
        mode: batch.mode,
        customPrompt: dto.customPrompt ?? batch.customPrompt,
        textbookId: batch.textbookId?.toString() ?? null,
        ragChapterOrder: batch.ragChapterOrder,
        ragPageStart: batch.ragPageStart,
        ragPageEnd: batch.ragPageEnd,
        ragQuery: batch.ragQuery,
      },
      context,
    );

    const figureContext = await this.loadFigureVisionContext(
      tenantId,
      batch.mode,
      batch.figureUrl ?? null,
    );
    const includeDiagrams =
      dto.includeDiagrams ?? batch.includeDiagrams ?? false;

    const generated = await this.generatorProvider.generateQuestions({
      mode: batch.mode,
      language: batch.language,
      mediumName: context.mediumName,
      standardName: context.standardName,
      subjectName: context.subjectName,
      chapterName: context.chapterName,
      topicName: context.topicName,
      questionTypeName: context.questionTypeName,
      format,
      difficultyName: context.difficultyName,
      bloomName: context.bloomName,
      count: 1,
      customPrompt: dto.customPrompt?.trim() ?? batch.customPrompt,
      contextText: batch.contextText,
      sourceQuestion,
      ragExcerpts: toRagExcerpts(ragChunks),
      avoidStems: [...batchStems, ...existingStems].slice(0, 25),
      includeDiagrams,
      figureUrl: figureContext.figureUrl,
      figureImageDataUri: figureContext.imageDataUri,
      figureSvgContext: figureContext.svgText,
    });

    const replacement = generated.questions[0];
    const shouldTranslate = dto.includeBilingual ?? batch.includeBilingual;
    const itemFigureUrl = figureContext.figureUrl;
    const itemFigureSvg = sanitizeFigureSvg(replacement.figureSvg);
    let translated: AiDraftTranslationView | null = null;

    if (shouldTranslate) {
      const translation = await this.translationService.translateQuestion({
        sourceLanguage: batch.language,
        targetLanguage: batch.language === 'en' ? 'gu' : 'en',
        text: replacement.text,
        options: replacement.options,
        answer: replacement.answer,
        explanation: replacement.explanation,
      });

      translated = {
        text: translation.text,
        options: translation.options.map((opt, idx) => ({
          ...opt,
          figureUrl: replacement.options[idx]?.figureUrl ?? null,
          figureSvg: replacement.options[idx]?.figureSvg ?? null,
        })),
        answer: translation.answer,
        explanation: translation.explanation,
        provider: translation.provider,
        model: translation.model,
        figureUrl: itemFigureUrl,
        figureSvg: itemFigureSvg,
      };
    }

    const citation = resolveCitation(replacement.sourcePage, ragChunks);

    batch.items[itemIndex] = {
      draftId: currentItem.draftId,
      text: replacement.text,
      options: replacement.options,
      answer: replacement.answer,
      explanation: replacement.explanation,
      tags: replacement.tags,
      figureUrl: itemFigureUrl,
      figureSvg: itemFigureSvg,
      duplicateWarning: findDuplicateWarning(replacement.text, existingStems),
      sourcePage: citation.sourcePage,
      sourceExcerpt: citation.sourceExcerpt,
      translated,
      status: 'pending',
      savedQuestionId: null,
      savedSecondaryQuestionId: null,
    };

    await batch.save();

    return this.toBatchRecord(tenantId, batch);
  }

  async listBatches(
    auth: AuthIdentity,
    query: ListAiBatchesQueryDto,
  ): Promise<AiGenerationBatchesPage> {
    const tenantId = this.tenantScope(auth);
    const filter = { tenantId, deletedAt: null };
    const [batches, total] = await Promise.all([
      this.batchModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .exec(),
      this.batchModel.countDocuments(filter).exec(),
    ]);

    const items = await this.toBatchSummaries(tenantId, batches);

    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getBatch(
    auth: AuthIdentity,
    batchId: string,
  ): Promise<AiGenerationBatchRecord> {
    const tenantId = this.tenantScope(auth);
    const batch = await this.findBatch(tenantId, batchId);

    return this.toBatchRecord(tenantId, batch);
  }

  async deleteBatch(auth: AuthIdentity, batchId: string): Promise<void> {
    const tenantId = this.tenantScope(auth);
    const batch = await this.findBatch(tenantId, batchId);

    batch.deletedAt = new Date();
    await batch.save();
  }

  async saveBatch(
    auth: AuthIdentity,
    batchId: string,
    dto: SaveAiBatchDto,
  ): Promise<SaveAiBatchResult> {
    const tenantId = this.tenantScope(auth);
    const batch = await this.findBatch(tenantId, batchId);
    const defaultStatus: QuestionStatus = dto.status ?? 'inactive';
    const sourceLabel =
      dto.source?.trim() !== '' && dto.source !== undefined
        ? dto.source.trim()
        : 'AI Generated';

    const saveBilingual = dto.includeBilingual ?? batch.includeBilingual;
    const effectiveTargetChapterId =
      dto.targetChapterId ?? batch.targetChapterId?.toString() ?? null;
    const effectiveTargetTopicId =
      dto.targetTopicId ?? batch.targetTopicId?.toString() ?? null;

    if (saveBilingual && !effectiveTargetChapterId) {
      throw new BadRequestException(
        'Target medium chapter could not be mapped for bilingual saving.',
      );
    }

    const savedQuestions: QuestionRecord[] = [];
    const itemMap = new Map(
      batch.items.map((item, idx) => [item.draftId, idx]),
    );

    for (const payload of dto.items) {
      const index = itemMap.get(payload.draftId);

      if (index === undefined) {
        throw new BadRequestException(
          `Unknown draft item "${payload.draftId}" in this AI batch.`,
        );
      }

      const existing = batch.items[index];

      if (existing.status === 'saved') {
        throw new BadRequestException(
          `Draft "${payload.draftId}" has already been saved to the question bank.`,
        );
      }

      const normalizedPrimary = normalizeQuestionOptions(payload.options ?? []);

      if (normalizedPrimary.errors.length > 0) {
        throw new BadRequestException(normalizedPrimary.errors[0]);
      }

      const primaryTags = payload.tags ?? existing.tags;
      const itemFigureUrl =
        payload.figureUrl !== undefined
          ? normalizeFigureUrl(payload.figureUrl)
          : (existing.figureUrl ?? null);
      const itemFigureSvg =
        payload.figureSvg !== undefined
          ? sanitizeFigureSvg(payload.figureSvg)
          : (existing.figureSvg ?? null);

      const primaryPayload = {
        text: payload.text.trim(),
        chapterId: batch.chapterId.toString(),
        topicId: batch.topicId?.toString() ?? null,
        questionTypeId: batch.questionTypeId.toString(),
        difficultyLevelId: batch.difficultyLevelId.toString(),
        bloomLevelId: batch.bloomLevelId?.toString() ?? null,
        options: normalizedPrimary.value,
        answer: payload.answer?.trim() ?? '',
        explanation: payload.explanation?.trim() ?? '',
        source: sourceLabel,
        tags: primaryTags,
        figureUrl: itemFigureUrl,
        figureSvg: itemFigureSvg,
        status: defaultStatus,
      };

      const secondaryDraft = payload.translated ?? existing.translated;

      if (saveBilingual && secondaryDraft && effectiveTargetChapterId) {
        const normalizedSecondary = normalizeQuestionOptions(
          secondaryDraft.options ?? [],
        );

        if (normalizedSecondary.errors.length > 0) {
          throw new BadRequestException(normalizedSecondary.errors[0]);
        }

        const result = await this.questionsService.createBilingual(
          auth,
          {
            primary: primaryPayload,
            secondary: {
              text: secondaryDraft.text.trim(),
              chapterId: effectiveTargetChapterId,
              topicId: effectiveTargetTopicId,
              questionTypeId: batch.questionTypeId.toString(),
              difficultyLevelId: batch.difficultyLevelId.toString(),
              bloomLevelId: batch.bloomLevelId?.toString() ?? null,
              options: normalizedSecondary.value,
              answer: secondaryDraft.answer?.trim() ?? '',
              explanation: secondaryDraft.explanation?.trim() ?? '',
              source: sourceLabel,
              tags: primaryTags,
              figureUrl: itemFigureUrl,
              figureSvg: itemFigureSvg,
              status: defaultStatus,
            },
            secondaryTranslationStatus: 'ai_draft',
          },
          {
            generationSource: 'ai_generated',
            aiBatchId: batch._id,
          },
        );

        savedQuestions.push(result.primary);
        batch.items[index] = {
          draftId: existing.draftId,
          text: primaryPayload.text,
          options: primaryPayload.options,
          answer: primaryPayload.answer,
          explanation: primaryPayload.explanation,
          tags: primaryTags,
          figureUrl: itemFigureUrl,
          figureSvg: itemFigureSvg,
          duplicateWarning: existing.duplicateWarning,
          sourcePage: existing.sourcePage ?? null,
          sourceExcerpt: existing.sourceExcerpt ?? '',
          translated: {
            text: secondaryDraft.text.trim(),
            options: normalizedSecondary.value,
            answer: secondaryDraft.answer?.trim() ?? '',
            explanation: secondaryDraft.explanation?.trim() ?? '',
            provider: existing.translated?.provider ?? batch.provider,
            model: existing.translated?.model ?? batch.model,
            figureUrl: itemFigureUrl,
            figureSvg: itemFigureSvg,
          },
          status: 'saved',
          savedQuestionId: new Types.ObjectId(result.primary.id),
          savedSecondaryQuestionId: new Types.ObjectId(result.secondary.id),
        };
      } else {
        const created = await this.questionsService.create(
          auth,
          primaryPayload,
          {
            generationSource: 'ai_generated',
            aiBatchId: batch._id,
          },
        );

        savedQuestions.push(created);
        batch.items[index] = {
          draftId: existing.draftId,
          text: primaryPayload.text,
          options: primaryPayload.options,
          answer: primaryPayload.answer,
          explanation: primaryPayload.explanation,
          tags: primaryTags,
          figureUrl: itemFigureUrl,
          figureSvg: itemFigureSvg,
          duplicateWarning: existing.duplicateWarning,
          sourcePage: existing.sourcePage ?? null,
          sourceExcerpt: existing.sourceExcerpt ?? '',
          translated: existing.translated,
          status: 'saved',
          savedQuestionId: new Types.ObjectId(created.id),
          savedSecondaryQuestionId: null,
        };
      }
    }

    await batch.save();

    return {
      savedCount: savedQuestions.length,
      defaultStatus,
      savedQuestions,
      batch: await this.toBatchRecord(tenantId, batch),
    };
  }

  async getQuestionCounts(
    auth: AuthIdentity,
  ): Promise<AiQuestionCountsResponse> {
    const tenantId = this.tenantScope(auth);

    const [grouped, chapters, subjects, standards] = await Promise.all([
      this.questionModel
        .aggregate<{
          _id: {
            chapterId: Types.ObjectId;
            topicId: Types.ObjectId | null;
            questionTypeId: Types.ObjectId;
            difficultyLevelId: Types.ObjectId;
            bloomLevelId: Types.ObjectId | null;
          };
          count: number;
        }>([
          { $match: { tenantId, deletedAt: null } },
          {
            $group: {
              _id: {
                chapterId: '$chapterId',
                topicId: '$topicId',
                questionTypeId: '$questionTypeId',
                difficultyLevelId: '$difficultyLevelId',
                bloomLevelId: '$bloomLevelId',
              },
              count: { $sum: 1 },
            },
          },
        ])
        .exec(),
      this.chapterModel
        .find({ tenantId, deletedAt: null })
        .select('subjectId')
        .lean<Array<{ _id: Types.ObjectId; subjectId: Types.ObjectId }>>()
        .exec(),
      this.subjectModel
        .find({ tenantId, deletedAt: null })
        .select('standardId')
        .lean<Array<{ _id: Types.ObjectId; standardId: Types.ObjectId }>>()
        .exec(),
      this.standardModel
        .find({ tenantId, deletedAt: null })
        .select('mediumId')
        .lean<Array<{ _id: Types.ObjectId; mediumId: Types.ObjectId }>>()
        .exec(),
    ]);

    return aggregateQuestionCounts(grouped, chapters, subjects, standards);
  }

  private async resolveGenerationContext(
    tenantId: Types.ObjectId,
    dto: GenerateAiQuestionsDto,
  ): Promise<ResolvedCurriculumContext> {
    const chapter = await this.chapterModel
      .findOne({
        _id: new Types.ObjectId(dto.chapterId),
        tenantId,
        deletedAt: null,
      })
      .exec();

    if (!chapter || chapter.status !== 'active') {
      throw new BadRequestException(
        'Selected chapter must belong to your school and be active.',
      );
    }

    const subject = await this.subjectModel
      .findOne({ _id: chapter.subjectId, tenantId, deletedAt: null })
      .exec();

    if (!subject) {
      throw new BadRequestException('Subject for this chapter was not found.');
    }

    const standard = await this.standardModel
      .findOne({ _id: subject.standardId, tenantId, deletedAt: null })
      .exec();

    if (!standard) {
      throw new BadRequestException('Standard for this subject was not found.');
    }

    const medium = await this.mediumModel
      .findOne({ _id: standard.mediumId, tenantId, deletedAt: null })
      .exec();

    if (!medium) {
      throw new BadRequestException('Medium for this standard was not found.');
    }

    let topicId: Types.ObjectId | null = null;
    let topicName: string | null = null;

    if (dto.topicId) {
      const topic = await this.topicModel
        .findOne({
          _id: new Types.ObjectId(dto.topicId),
          tenantId,
          deletedAt: null,
        })
        .exec();

      if (!topic || !topic.chapterId.equals(chapter._id)) {
        throw new BadRequestException(
          'Selected topic must belong to the chosen chapter.',
        );
      }

      topicId = topic._id;
      topicName = topic.name;
    }

    const [questionType, difficultyLevel, bloomLevel] = await Promise.all([
      this.questionTypeModel
        .findOne({
          _id: new Types.ObjectId(dto.questionTypeId),
          tenantId,
          deletedAt: null,
        })
        .exec(),
      this.difficultyLevelModel
        .findOne({
          _id: new Types.ObjectId(dto.difficultyLevelId),
          tenantId,
          deletedAt: null,
        })
        .exec(),
      dto.bloomLevelId
        ? this.bloomLevelModel
            .findOne({
              _id: new Types.ObjectId(dto.bloomLevelId),
              tenantId,
              deletedAt: null,
            })
            .exec()
        : Promise.resolve(null),
    ]);

    if (!questionType || questionType.status !== 'active') {
      throw new BadRequestException('Selected question type must be active.');
    }

    if (!difficultyLevel || difficultyLevel.status !== 'active') {
      throw new BadRequestException(
        'Selected difficulty level must be active.',
      );
    }

    if (dto.bloomLevelId && (!bloomLevel || bloomLevel.status !== 'active')) {
      throw new BadRequestException('Selected Bloom level must be active.');
    }

    const language = inferLanguageFromMedium(medium.name, medium.code);
    let targetChapterId: Types.ObjectId | null = null;
    let targetTopicId: Types.ObjectId | null = null;

    if (dto.includeBilingual) {
      if (dto.targetChapterId) {
        targetChapterId = new Types.ObjectId(dto.targetChapterId);
        targetTopicId = dto.targetTopicId
          ? new Types.ObjectId(dto.targetTopicId)
          : null;
      } else {
        const mapped = await this.crossMediumMapper.mapChapterAndTopic(
          tenantId,
          language === 'en' ? 'gu' : 'en',
          chapter._id.toString(),
          topicId?.toString() ?? null,
        );

        targetChapterId = mapped.chapterId
          ? new Types.ObjectId(mapped.chapterId)
          : null;
        targetTopicId = mapped.topicId
          ? new Types.ObjectId(mapped.topicId)
          : null;
      }
    }

    return {
      chapterId: chapter._id,
      chapterName: chapter.name,
      topicId,
      topicName,
      subjectName: subject.name,
      standardName: standard.name,
      mediumName: medium.name,
      language,
      questionTypeId: questionType._id,
      questionTypeName: questionType.name,
      difficultyLevelId: difficultyLevel._id,
      difficultyName: difficultyLevel.name,
      bloomLevelId: bloomLevel?._id ?? null,
      bloomName: bloomLevel?.name ?? null,
      targetChapterId,
      targetTopicId,
    };
  }

  private async resolveSourceQuestion(
    tenantId: Types.ObjectId,
    sourceQuestionId: string | null,
  ): Promise<{
    text: string;
    options: QuestionOptionRecord[];
    answer: string;
    explanation: string;
  } | null> {
    if (!sourceQuestionId) {
      return null;
    }

    const question = await this.questionModel
      .findOne({
        _id: new Types.ObjectId(sourceQuestionId),
        tenantId,
        deletedAt: null,
      })
      .exec();

    if (!question) {
      throw new NotFoundException('Source question for variation not found.');
    }

    return {
      text: question.text,
      options: (question.options ?? []).map((opt) => ({
        key: opt.key,
        text: opt.text,
        isCorrect: opt.isCorrect,
      })),
      answer: question.answer,
      explanation: question.explanation,
    };
  }

  private async loadExistingStems(
    tenantId: Types.ObjectId,
    chapterId: Types.ObjectId,
  ): Promise<string[]> {
    const existing = await this.questionModel
      .find({ tenantId, chapterId, deletedAt: null })
      .sort({ createdAt: -1 })
      .limit(30)
      .select('text')
      .exec();

    return existing.map((q) => q.text);
  }

  private async findBatch(
    tenantId: Types.ObjectId,
    batchId: string,
  ): Promise<AiGenerationBatchDocument> {
    if (!Types.ObjectId.isValid(batchId)) {
      throw new NotFoundException('AI generation batch not found.');
    }

    const batch = await this.batchModel
      .findOne({
        _id: new Types.ObjectId(batchId),
        tenantId,
        deletedAt: null,
      })
      .exec();

    if (!batch) {
      throw new NotFoundException('AI generation batch not found.');
    }

    return batch;
  }

  private async toBatchSummaries(
    tenantId: Types.ObjectId,
    batches: AiGenerationBatchDocument[],
  ): Promise<AiGenerationBatchSummary[]> {
    if (batches.length === 0) {
      return [];
    }

    const chapterIds = uniqueObjectIds([
      ...batches.map((b) => b.chapterId),
      ...batches
        .map((b) => b.targetChapterId)
        .filter((id): id is Types.ObjectId => id !== null),
    ]);
    const topicIds = uniqueObjectIds([
      ...batches
        .map((b) => b.topicId)
        .filter((id): id is Types.ObjectId => id !== null),
      ...batches
        .map((b) => b.targetTopicId)
        .filter((id): id is Types.ObjectId => id !== null),
    ]);
    const questionTypeIds = uniqueObjectIds(
      batches.map((b) => b.questionTypeId),
    );
    const difficultyIds = uniqueObjectIds(
      batches.map((b) => b.difficultyLevelId),
    );
    const bloomIds = uniqueObjectIds(
      batches
        .map((b) => b.bloomLevelId)
        .filter((id): id is Types.ObjectId => id !== null),
    );

    const [chapters, topics, questionTypes, difficulties, blooms] =
      await Promise.all([
        this.chapterModel.find({ _id: { $in: chapterIds }, tenantId }).exec(),
        topicIds.length > 0
          ? this.topicModel.find({ _id: { $in: topicIds }, tenantId }).exec()
          : Promise.resolve([]),
        this.questionTypeModel
          .find({ _id: { $in: questionTypeIds }, tenantId })
          .exec(),
        this.difficultyLevelModel
          .find({ _id: { $in: difficultyIds }, tenantId })
          .exec(),
        bloomIds.length > 0
          ? this.bloomLevelModel
              .find({ _id: { $in: bloomIds }, tenantId })
              .exec()
          : Promise.resolve([]),
      ]);

    const subjectIds = uniqueObjectIds(chapters.map((c) => c.subjectId));
    const subjects =
      subjectIds.length > 0
        ? await this.subjectModel
            .find({ _id: { $in: subjectIds }, tenantId })
            .exec()
        : [];
    const standardIds = uniqueObjectIds(subjects.map((s) => s.standardId));
    const standards =
      standardIds.length > 0
        ? await this.standardModel
            .find({ _id: { $in: standardIds }, tenantId })
            .exec()
        : [];
    const mediumIds = uniqueObjectIds(standards.map((s) => s.mediumId));
    const mediums =
      mediumIds.length > 0
        ? await this.mediumModel
            .find({ _id: { $in: mediumIds }, tenantId })
            .exec()
        : [];

    const chapterMap = new Map(chapters.map((c) => [c._id.toString(), c]));
    const subjectMap = new Map(subjects.map((s) => [s._id.toString(), s]));
    const standardMap = new Map(standards.map((s) => [s._id.toString(), s]));
    const mediumMap = new Map(mediums.map((m) => [m._id.toString(), m.name]));
    const topicMap = new Map(topics.map((t) => [t._id.toString(), t.name]));
    const qtMap = new Map(questionTypes.map((q) => [q._id.toString(), q.name]));
    const diffMap = new Map(
      difficulties.map((d) => [d._id.toString(), d.name]),
    );
    const bloomMap = new Map(blooms.map((b) => [b._id.toString(), b.name]));

    return batches.map((batch) => {
      const chapter = chapterMap.get(batch.chapterId.toString());
      const subject = chapter
        ? subjectMap.get(chapter.subjectId.toString())
        : undefined;
      const standard = subject
        ? standardMap.get(subject.standardId.toString())
        : undefined;
      const createdAt = batch.get('createdAt') as Date | undefined;

      return {
        id: batch._id.toString(),
        title: batch.title,
        mode: batch.mode,
        language: batch.language,
        includeBilingual: batch.includeBilingual,
        chapterId: batch.chapterId.toString(),
        chapterName: chapter?.name ?? 'Unknown',
        subjectName: subject?.name ?? 'Unknown',
        standardName: standard?.name ?? 'Unknown',
        mediumName: standard
          ? (mediumMap.get(standard.mediumId.toString()) ?? 'Unknown')
          : 'Unknown',
        topicId: batch.topicId?.toString() ?? null,
        topicName: batch.topicId
          ? (topicMap.get(batch.topicId.toString()) ?? 'Unknown')
          : null,
        questionTypeId: batch.questionTypeId.toString(),
        questionTypeName:
          qtMap.get(batch.questionTypeId.toString()) ?? 'Unknown',
        difficultyLevelId: batch.difficultyLevelId.toString(),
        difficultyLevelName:
          diffMap.get(batch.difficultyLevelId.toString()) ?? 'Unknown',
        bloomLevelId: batch.bloomLevelId?.toString() ?? null,
        bloomLevelName: batch.bloomLevelId
          ? (bloomMap.get(batch.bloomLevelId.toString()) ?? null)
          : null,
        count: batch.count,
        generatedCount: batch.items.length,
        savedCount: batch.items.filter((item) => item.status === 'saved')
          .length,
        provider: batch.provider,
        model: batch.model,
        durationMs: batch.durationMs,
        createdAt: (createdAt ?? new Date()).toISOString(),
      };
    });
  }

  private async toBatchRecord(
    tenantId: Types.ObjectId,
    batch: AiGenerationBatchDocument,
  ): Promise<AiGenerationBatchRecord> {
    const [summary] = await this.toBatchSummaries(tenantId, [batch]);
    const [targetChapter, targetTopic] = await Promise.all([
      batch.targetChapterId
        ? this.chapterModel
            .findOne({ _id: batch.targetChapterId, tenantId })
            .select('name')
            .exec()
        : Promise.resolve(null),
      batch.targetTopicId
        ? this.topicModel
            .findOne({ _id: batch.targetTopicId, tenantId })
            .select('name')
            .exec()
        : Promise.resolve(null),
    ]);

    return {
      ...summary,
      targetChapterId: batch.targetChapterId?.toString() ?? null,
      targetChapterName: targetChapter?.name ?? null,
      targetTopicId: batch.targetTopicId?.toString() ?? null,
      targetTopicName: targetTopic?.name ?? null,
      customPrompt: batch.customPrompt,
      contextText: batch.contextText,
      sourceQuestionId: batch.sourceQuestionId?.toString() ?? null,
      textbookId: batch.textbookId?.toString() ?? null,
      ragChapterOrder: batch.ragChapterOrder ?? null,
      ragPageStart: batch.ragPageStart ?? null,
      ragPageEnd: batch.ragPageEnd ?? null,
      ragQuery: batch.ragQuery ?? '',
      includeDiagrams: Boolean(batch.includeDiagrams),
      figureUrl: batch.figureUrl ?? null,
      items: batch.items.map(toDraftItemView),
    };
  }

  private async loadRagChunks(
    tenantId: Types.ObjectId,
    dto: Pick<
      GenerateAiQuestionsDto,
      | 'mode'
      | 'textbookId'
      | 'ragChapterOrder'
      | 'ragPageStart'
      | 'ragPageEnd'
      | 'ragQuery'
      | 'customPrompt'
    >,
    context: ResolvedCurriculumContext,
  ): Promise<RetrievedTextbookChunk[]> {
    if (dto.mode !== 'textbook_rag') {
      return [];
    }

    if (!dto.textbookId) {
      throw new BadRequestException(
        'textbookId is required when generating in textbook_rag mode.',
      );
    }

    const queryParts = [
      dto.ragQuery?.trim() ?? '',
      context.topicName ?? '',
      dto.customPrompt?.trim() ?? '',
      context.chapterName,
    ].filter((part) => part !== '');

    const chunks = await this.textbookRagService.retrieveContext({
      textbookId: dto.textbookId,
      tenantId: tenantId.toString(),
      queryText: queryParts.join(' '),
      chapterOrder: dto.ragChapterOrder ?? null,
      pageStart: dto.ragPageStart ?? null,
      pageEnd: dto.ragPageEnd ?? null,
      topK: 6,
    });

    if (chunks.length === 0) {
      throw new BadRequestException(
        'No matching content found in the selected textbook for that chapter or page range.',
      );
    }

    return chunks;
  }

  private async loadFigureVisionContext(
    tenantId: Types.ObjectId,
    mode: string,
    rawFigureUrl: string | null,
  ): Promise<{
    figureUrl: string | null;
    imageDataUri: string | null;
    svgText: string | null;
  }> {
    if (mode !== 'figure_vision') {
      return { figureUrl: null, imageDataUri: null, svgText: null };
    }

    const cleanUrl = normalizeFigureUrl(rawFigureUrl);
    const tenantStr = tenantId.toString();
    const expectedPrefix = `/api/questions/figures/${tenantStr}/`;

    if (!cleanUrl || !cleanUrl.startsWith(expectedPrefix)) {
      throw new BadRequestException(
        'Please upload or crop a figure diagram before generating in figure_vision mode.',
      );
    }

    const fileName = cleanUrl.slice(expectedPrefix.length);
    const file = await this.questionsService.readFigure(tenantStr, fileName);

    if (file.isSvg) {
      return {
        figureUrl: cleanUrl,
        imageDataUri: null,
        svgText: file.buffer.toString('utf8'),
      };
    }

    const base64 = file.buffer.toString('base64');

    return {
      figureUrl: cleanUrl,
      imageDataUri: `data:${file.contentType};base64,${base64}`,
      svgText: null,
    };
  }

  private tenantScope(auth: AuthIdentity): Types.ObjectId {
    if (!auth.tenantId || !Types.ObjectId.isValid(auth.tenantId)) {
      throw new UnauthorizedException('School access token is required.');
    }

    return new Types.ObjectId(auth.tenantId);
  }

  private actorId(auth: AuthIdentity): Types.ObjectId | null {
    return Types.ObjectId.isValid(auth.id) ? new Types.ObjectId(auth.id) : null;
  }
}

function toDraftItemView(item: AiGeneratedDraftItem): AiGeneratedDraftItemView {
  return {
    draftId: item.draftId,
    text: item.text,
    options: (item.options ?? []).map((opt) => ({
      key: opt.key,
      text: opt.text,
      isCorrect: opt.isCorrect,
      figureUrl: opt.figureUrl ?? null,
      figureSvg: opt.figureSvg ?? null,
    })),
    answer: item.answer,
    explanation: item.explanation,
    tags: [...(item.tags ?? [])],
    figureUrl: item.figureUrl ?? null,
    figureSvg: item.figureSvg ?? null,
    duplicateWarning: item.duplicateWarning ?? null,
    sourcePage: item.sourcePage ?? null,
    sourceExcerpt: item.sourceExcerpt ?? '',
    translated: item.translated
      ? {
          text: item.translated.text,
          options: (item.translated.options ?? []).map((opt) => ({
            key: opt.key,
            text: opt.text,
            isCorrect: opt.isCorrect,
            figureUrl: opt.figureUrl ?? null,
            figureSvg: opt.figureSvg ?? null,
          })),
          answer: item.translated.answer,
          explanation: item.translated.explanation,
          provider: item.translated.provider ?? '',
          model: item.translated.model ?? '',
          figureUrl: item.translated.figureUrl ?? null,
          figureSvg: item.translated.figureSvg ?? null,
        }
      : null,
    status: item.status,
    savedQuestionId: item.savedQuestionId?.toString() ?? null,
    savedSecondaryQuestionId: item.savedSecondaryQuestionId?.toString() ?? null,
  };
}

function toRagExcerpts(
  chunks: RetrievedTextbookChunk[],
): RagExcerptPromptItem[] | undefined {
  if (chunks.length === 0) {
    return undefined;
  }

  return chunks.map((chunk) => ({
    pageNumber: chunk.pageNumber,
    heading: chunk.heading,
    content: chunk.content,
  }));
}

function resolveCitation(
  requestedPage: number | null | undefined,
  chunks: RetrievedTextbookChunk[],
): { sourcePage: number | null; sourceExcerpt: string } {
  if (chunks.length === 0) {
    return { sourcePage: null, sourceExcerpt: '' };
  }

  const matched =
    (requestedPage
      ? chunks.find((chunk) => chunk.pageNumber === requestedPage)
      : undefined) ?? chunks[0]!;

  return {
    sourcePage: requestedPage ?? matched.pageNumber,
    sourceExcerpt: matched.content.slice(0, 320),
  };
}

function buildBatchTitle(
  context: ResolvedCurriculumContext,
  count: number,
): string {
  return `${context.standardName} ${context.subjectName} — ${context.chapterName} (${context.questionTypeName} × ${count})`;
}

function uniqueObjectIds(ids: Types.ObjectId[]): Types.ObjectId[] {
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

function addCount(
  target: Record<string, number>,
  id: string | null | undefined,
  delta: number,
): void {
  if (!id) {
    return;
  }

  target[id] = (target[id] ?? 0) + delta;
}

export function aggregateQuestionCounts(
  grouped: ReadonlyArray<{
    _id: {
      chapterId: Types.ObjectId;
      topicId: Types.ObjectId | null;
      questionTypeId: Types.ObjectId;
      difficultyLevelId: Types.ObjectId;
      bloomLevelId: Types.ObjectId | null;
    };
    count: number;
  }>,
  chapters: ReadonlyArray<{ _id: Types.ObjectId; subjectId: Types.ObjectId }>,
  subjects: ReadonlyArray<{ _id: Types.ObjectId; standardId: Types.ObjectId }>,
  standards: ReadonlyArray<{ _id: Types.ObjectId; mediumId: Types.ObjectId }>,
): AiQuestionCountsResponse {
  const chapterToSubject = new Map(
    chapters.map((c) => [c._id.toString(), c.subjectId.toString()]),
  );
  const subjectToStandard = new Map(
    subjects.map((s) => [s._id.toString(), s.standardId.toString()]),
  );
  const standardToMedium = new Map(
    standards.map((st) => [st._id.toString(), st.mediumId.toString()]),
  );

  const byMedium: Record<string, number> = {};
  const byStandard: Record<string, number> = {};
  const bySubject: Record<string, number> = {};
  const byChapter: Record<string, number> = {};
  const byTopic: Record<string, number> = {};
  const byQuestionType: Record<string, number> = {};
  const byDifficulty: Record<string, number> = {};
  const byBloom: Record<string, number> = {};
  const buckets: QuestionCountBucket[] = [];
  let total = 0;

  for (const row of grouped) {
    const count = row.count;
    const chapterId = row._id.chapterId?.toString() ?? '';
    const subjectId = chapterToSubject.get(chapterId) ?? '';
    const standardId = subjectToStandard.get(subjectId) ?? '';
    const mediumId = standardToMedium.get(standardId) ?? '';
    const topicId = row._id.topicId?.toString() ?? null;
    const questionTypeId = row._id.questionTypeId?.toString() ?? '';
    const difficultyLevelId = row._id.difficultyLevelId?.toString() ?? '';
    const bloomLevelId = row._id.bloomLevelId?.toString() ?? null;

    total += count;
    addCount(byMedium, mediumId, count);
    addCount(byStandard, standardId, count);
    addCount(bySubject, subjectId, count);
    addCount(byChapter, chapterId, count);
    addCount(byTopic, topicId, count);
    addCount(byQuestionType, questionTypeId, count);
    addCount(byDifficulty, difficultyLevelId, count);
    addCount(byBloom, bloomLevelId, count);

    buckets.push({
      mediumId,
      standardId,
      subjectId,
      chapterId,
      topicId,
      questionTypeId,
      difficultyLevelId,
      bloomLevelId,
      count,
    });
  }

  return {
    total,
    byMedium,
    byStandard,
    bySubject,
    byChapter,
    byTopic,
    byQuestionType,
    byDifficulty,
    byBloom,
    buckets,
  };
}
