import {
  BadRequestException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import type { AuthIdentity } from '../../auth/auth.types.js';
import {
  AutoMcqConfig,
  type AutoMcqConfigDocument,
} from '../../schemas/auto-mcq-config.schema.js';
import {
  AutoMcqRunLog,
  type AutoMcqRunBreakdownItem,
  type AutoMcqRunLogDocument,
  type AutoMcqRunStatus,
  type AutoMcqTrigger,
} from '../../schemas/auto-mcq-run-log.schema.js';
import { BloomLevel } from '../../schemas/bloom-level.schema.js';
import { Chapter } from '../../schemas/chapter.schema.js';
import { DifficultyLevel } from '../../schemas/difficulty-level.schema.js';
import { Medium } from '../../schemas/medium.schema.js';
import { QuestionType } from '../../schemas/question-type.schema.js';
import { Question } from '../../schemas/question.schema.js';
import { Standard } from '../../schemas/standard.schema.js';
import { Subject } from '../../schemas/subject.schema.js';
import { Textbook } from '../../schemas/textbook.schema.js';
import { Topic } from '../../schemas/topic.schema.js';
import { TextbookRagService } from '../../textbooks/textbook-rag.service.js';
import {
  QUESTION_GENERATOR_PROVIDER,
  type QuestionGeneratorProvider,
} from '../ai-questions/ai-questions.types.js';
import {
  classifyQuestionFormat,
  findDuplicateWarning,
} from '../ai-questions/generation/question-prompt.builder.js';
import { normalizeQuestionOptions } from '../questions/question-options.js';
import { inferLanguageFromMedium } from '../shared/bilingual.utils.js';
import { LlmRouterService } from '../shared/llm-router.service.js';
import {
  planAutoMcqSlots,
  type ExistingQuestionBucket,
  type PlannedAutoMcqSlot,
  type PlannerChapter,
  type PlannerMedium,
  type PlannerStandard,
  type PlannerSubject,
  type PlannerTaxonomyOption,
  type PlannerTextbook,
  type PlannerTopic,
} from './auto-mcq-planner.js';
import type {
  AutoMcqConfigRecord,
  AutoMcqRunLogRecord,
  AutoMcqRunsPage,
  AutoMcqStatusResponse,
} from './auto-mcq.types.js';
import type {
  ListAutoMcqRunsQueryDto,
  UpdateAutoMcqConfigDto,
} from './dto/auto-mcq.dto.js';

const LOCK_LEASE_MS = 10 * 60 * 1000;

@Injectable()
export class AutoMcqService {
  constructor(
    @InjectModel(AutoMcqConfig.name)
    private readonly configModel: Model<AutoMcqConfig>,
    @InjectModel(AutoMcqRunLog.name)
    private readonly runLogModel: Model<AutoMcqRunLog>,
    @InjectModel(Textbook.name)
    private readonly textbookModel: Model<Textbook>,
    @InjectModel(Medium.name)
    private readonly mediumModel: Model<Medium>,
    @InjectModel(Standard.name)
    private readonly standardModel: Model<Standard>,
    @InjectModel(Subject.name)
    private readonly subjectModel: Model<Subject>,
    @InjectModel(Chapter.name)
    private readonly chapterModel: Model<Chapter>,
    @InjectModel(Topic.name)
    private readonly topicModel: Model<Topic>,
    @InjectModel(QuestionType.name)
    private readonly questionTypeModel: Model<QuestionType>,
    @InjectModel(DifficultyLevel.name)
    private readonly difficultyLevelModel: Model<DifficultyLevel>,
    @InjectModel(BloomLevel.name)
    private readonly bloomLevelModel: Model<BloomLevel>,
    @InjectModel(Question.name)
    private readonly questionModel: Model<Question>,
    @Inject(QUESTION_GENERATOR_PROVIDER)
    private readonly generatorProvider: QuestionGeneratorProvider,
    private readonly textbookRagService: TextbookRagService,
    private readonly llmRouterService: LlmRouterService,
    private readonly configService: ConfigService,
  ) {}

  async getStatus(auth: AuthIdentity): Promise<AutoMcqStatusResponse> {
    const tenantId = this.tenantScope(auth);
    const config = await this.ensureConfig(tenantId);
    const [aiHealth, contextData, todaySavedCount] = await Promise.all([
      this.llmRouterService.checkHealth(),
      this.loadPlanningInputs(tenantId, config),
      this.countTodaySaved(tenantId),
    ]);

    const preview = planAutoMcqSlots({
      ...contextData,
      totalQuestions: config.questionsPerRun,
      cursorIndex: config.cursorIndex,
    });

    return {
      config: this.toConfigRecord(config),
      schedulerEnabledInEnv:
        this.configService.get<boolean>('autoMcq.enabled') ?? false,
      aiHealth,
      readyTextbooksCount: contextData.textbooks.length,
      matchedChaptersCount: preview.matchedChapterCount,
      todaySavedCount,
    };
  }

  async updateConfig(
    auth: AuthIdentity,
    dto: UpdateAutoMcqConfigDto,
  ): Promise<AutoMcqStatusResponse> {
    const tenantId = this.tenantScope(auth);
    await this.ensureConfig(tenantId);

    await this.configModel
      .updateOne(
        { tenantId },
        {
          $set: {
            enabled: dto.enabled,
            questionsPerRun: dto.questionsPerRun,
            intervalMinutes: dto.intervalMinutes,
            dailyCap: dto.dailyCap,
            defaultStatus: dto.defaultStatus,
            mediumIds: (dto.mediumIds ?? []).map(
              (id) => new Types.ObjectId(id),
            ),
            standardIds: (dto.standardIds ?? []).map(
              (id) => new Types.ObjectId(id),
            ),
            subjectIds: (dto.subjectIds ?? []).map(
              (id) => new Types.ObjectId(id),
            ),
            difficultyWeights: (dto.difficultyWeights ?? []).map((w) => ({
              difficultyLevelId: new Types.ObjectId(w.id),
              weight: w.weight,
            })),
            bloomWeights: (dto.bloomWeights ?? []).map((w) => ({
              bloomLevelId: new Types.ObjectId(w.id),
              weight: w.weight,
            })),
            customInstructions: dto.customInstructions ?? '',
            updatedBy: Types.ObjectId.isValid(auth.id)
              ? new Types.ObjectId(auth.id)
              : null,
          },
        },
      )
      .exec();

    return this.getStatus(auth);
  }

  async listRuns(
    auth: AuthIdentity,
    query: ListAutoMcqRunsQueryDto,
  ): Promise<AutoMcqRunsPage> {
    const tenantId = this.tenantScope(auth);
    const [docs, total] = await Promise.all([
      this.runLogModel
        .find({ tenantId })
        .sort({ startedAt: -1, _id: -1 })
        .skip((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .exec(),
      this.runLogModel.countDocuments({ tenantId }).exec(),
    ]);

    return {
      items: docs.map((doc) => this.toRunRecord(doc)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async runNow(
    auth: AuthIdentity,
    overrideCount?: number,
  ): Promise<AutoMcqRunLogRecord> {
    const tenantId = this.tenantScope(auth);
    const actorId = Types.ObjectId.isValid(auth.id)
      ? new Types.ObjectId(auth.id)
      : null;

    return this.executeRun(tenantId, 'manual', overrideCount, actorId);
  }

  async runScheduledForTenant(
    tenantId: Types.ObjectId,
    trigger: AutoMcqTrigger,
  ): Promise<AutoMcqRunLogRecord | null> {
    const config = await this.configModel.findOne({ tenantId }).exec();
    if (!config || !config.enabled) {
      return null;
    }

    const now = Date.now();
    if (
      config.lastSuccessAt &&
      now - config.lastSuccessAt.getTime() < config.intervalMinutes * 60_000
    ) {
      return null;
    }

    return this.executeRun(tenantId, trigger, undefined, config.updatedBy);
  }

  private async executeRun(
    tenantId: Types.ObjectId,
    trigger: AutoMcqTrigger,
    overrideCount: number | undefined,
    actorId: Types.ObjectId | null,
  ): Promise<AutoMcqRunLogRecord> {
    const startedAt = new Date();
    await this.ensureConfig(tenantId);

    const lockExpiry = new Date(startedAt.getTime() + LOCK_LEASE_MS);
    const locked = await this.configModel
      .findOneAndUpdate(
        {
          tenantId,
          $or: [{ lockUntil: null }, { lockUntil: { $lt: startedAt } }],
        },
        { $set: { lockUntil: lockExpiry, lastRunAt: startedAt } },
        { returnDocument: 'after' },
      )
      .exec();

    if (!locked) {
      throw new BadRequestException(
        'An auto-generation run is already in progress for this school.',
      );
    }

    try {
      const todaySaved = await this.countTodaySaved(tenantId);
      const remainingDaily = Math.max(0, locked.dailyCap - todaySaved);
      const desiredCount = overrideCount ?? locked.questionsPerRun;
      const effectiveCount = Math.min(desiredCount, remainingDaily);

      if (effectiveCount <= 0) {
        return this.recordSkippedRun(
          tenantId,
          startedAt,
          trigger,
          'skipped_daily_cap',
          desiredCount,
          `Daily cap of ${locked.dailyCap} auto-generated questions reached.`,
        );
      }

      const health = await this.llmRouterService.checkHealth();
      if (!health.online) {
        const message = health.reason ?? 'AI router is offline.';
        if (trigger === 'manual') {
          throw new BadRequestException(message);
        }
        return this.recordSkippedRunIfChanged(
          tenantId,
          startedAt,
          trigger,
          'skipped_ai_offline',
          effectiveCount,
          message,
        );
      }

      const mcqType = await this.findMcqQuestionType(tenantId);
      if (!mcqType) {
        return this.recordSkippedRun(
          tenantId,
          startedAt,
          trigger,
          'skipped_no_materials',
          effectiveCount,
          'No active MCQ question type found in Masters.',
        );
      }

      const planningInputs = await this.loadPlanningInputs(
        tenantId,
        locked,
        mcqType._id,
      );
      const plan = planAutoMcqSlots({
        ...planningInputs,
        totalQuestions: effectiveCount,
        cursorIndex: locked.cursorIndex,
      });

      if (plan.slots.length === 0) {
        const diagnostic = await this.diagnoseNoMaterials(
          tenantId,
          planningInputs,
          plan.matchedSubjectCount,
        );
        return this.recordSkippedRun(
          tenantId,
          startedAt,
          trigger,
          'skipped_no_materials',
          effectiveCount,
          diagnostic,
        );
      }

      const breakdown: AutoMcqRunBreakdownItem[] = [];
      let totalGenerated = 0;
      let totalDuplicateSkipped = 0;
      let totalSaved = 0;
      let providerUsed = '';
      let modelUsed = '';

      for (const slot of plan.slots) {
        const slotOutcome = await this.processSlot(
          tenantId,
          locked,
          mcqType._id,
          mcqType.name,
          slot,
          actorId,
        );
        breakdown.push(slotOutcome.item);
        totalGenerated += slotOutcome.generatedCount;
        totalDuplicateSkipped += slotOutcome.item.skippedDuplicates;
        totalSaved += slotOutcome.item.saved;
        if (!providerUsed && slotOutcome.provider) {
          providerUsed = slotOutcome.provider;
        }
        if (!modelUsed && slotOutcome.model) {
          modelUsed = slotOutcome.model;
        }
      }

      const finishedAt = new Date();
      let status: AutoMcqRunStatus = 'completed';
      if (totalSaved === 0 && breakdown.some((b) => b.error !== '')) {
        status = 'failed';
      } else if (totalSaved < effectiveCount) {
        status = 'partial';
      }

      if (totalSaved > 0) {
        await this.configModel
          .updateOne(
            { tenantId },
            {
              $set: {
                lastSuccessAt: finishedAt,
                cursorIndex: plan.nextCursorIndex,
              },
            },
          )
          .exec();
      } else {
        await this.configModel
          .updateOne(
            { tenantId },
            { $set: { cursorIndex: plan.nextCursorIndex } },
          )
          .exec();
      }

      const logDoc = await this.runLogModel.create({
        tenantId,
        startedAt,
        finishedAt,
        trigger,
        status,
        aiProvider: providerUsed,
        aiModel: modelUsed,
        requestedCount: effectiveCount,
        generatedCount: totalGenerated,
        duplicateSkippedCount: totalDuplicateSkipped,
        savedCount: totalSaved,
        itemsBreakdown: breakdown,
        errorMessage: '',
      });

      return this.toRunRecord(logDoc);
    } finally {
      await this.configModel
        .updateOne({ tenantId }, { $set: { lockUntil: null } })
        .exec();
    }
  }

  private async processSlot(
    tenantId: Types.ObjectId,
    config: AutoMcqConfigDocument,
    mcqTypeId: Types.ObjectId,
    mcqTypeName: string,
    slot: PlannedAutoMcqSlot,
    actorId: Types.ObjectId | null,
  ): Promise<{
    item: AutoMcqRunBreakdownItem;
    generatedCount: number;
    provider: string;
    model: string;
  }> {
    const queryText = [slot.subjectName, slot.chapterName, slot.topicName ?? '']
      .filter(Boolean)
      .join(' ');

    try {
      const excerpts = await this.textbookRagService.retrieveContext({
        textbookId: slot.textbookId,
        tenantId: tenantId.toString(),
        chapterOrder: slot.chapterOrder,
        pageStart: slot.pageStart ?? undefined,
        pageEnd: slot.pageEnd ?? undefined,
        queryText,
        topK: 5,
      });

      const chapterObjectId = new Types.ObjectId(slot.chapterId);
      const existingQuestions = await this.questionModel
        .find({ tenantId, chapterId: chapterObjectId, deletedAt: null })
        .select('text')
        .sort({ createdAt: -1 })
        .limit(80)
        .lean<Array<{ text: string }>>()
        .exec();

      const existingStems = existingQuestions.map((q) => q.text);

      const generated = await this.generatorProvider.generateQuestions({
        mode: excerpts.length > 0 ? 'textbook_rag' : 'syllabus',
        language: slot.language,
        mediumName: slot.mediumName,
        standardName: slot.standardName,
        subjectName: slot.subjectName,
        chapterName: slot.chapterName,
        topicName: slot.topicName,
        questionTypeName: mcqTypeName,
        format: 'mcq',
        difficultyName: slot.difficultyName,
        bloomName: slot.bloomName,
        count: slot.count,
        customPrompt:
          config.customInstructions ||
          'Create accurate exam-grade MCQs (suitable for CBSE/GSEB Boards and JEE/NEET/GUJCET practice) directly from the textbook excerpts.',
        contextText: '',
        sourceQuestion: null,
        ragExcerpts: excerpts.map((chunk) => ({
          pageNumber: chunk.pageNumber,
          heading: chunk.heading || slot.chapterName,
          content: chunk.content,
        })),
        avoidStems: existingStems.slice(0, 20),
      });

      let skippedDuplicates = 0;
      const savedQuestionIds: string[] = [];

      for (const draft of generated.questions) {
        const optionResult = normalizeQuestionOptions(draft.options);
        const normalizedOptions = optionResult.value;
        const correctOption = normalizedOptions.find((o) => o.isCorrect);
        const correctCount = normalizedOptions.filter(
          (o) => o.isCorrect,
        ).length;
        if (
          draft.text.trim() === '' ||
          optionResult.errors.length > 0 ||
          normalizedOptions.length < 4 ||
          correctCount !== 1
        ) {
          continue;
        }

        if (findDuplicateWarning(draft.text, existingStems) !== null) {
          skippedDuplicates += 1;
          continue;
        }

        const pageNote = draft.sourcePage ? ` (p. ${draft.sourcePage})` : '';
        const doc = await this.questionModel.create({
          tenantId,
          chapterId: chapterObjectId,
          topicId: slot.topicId ? new Types.ObjectId(slot.topicId) : null,
          questionTypeId: mcqTypeId,
          difficultyLevelId: new Types.ObjectId(slot.difficultyLevelId),
          bloomLevelId: slot.bloomLevelId
            ? new Types.ObjectId(slot.bloomLevelId)
            : null,
          text: draft.text,
          options: normalizedOptions,
          answer: draft.answer.trim() || correctOption?.text || 'A',
          explanation: draft.explanation,
          source: `${slot.textbookTitle}${pageNote}`.slice(0, 200),
          tags: draft.tags,
          status: config.defaultStatus,
          language: slot.language,
          translationGroupId: null,
          translatedFromId: null,
          translationStatus: 'original',
          generationSource: 'ai_generated',
          aiBatchId: null,
          createdBy: actorId,
          updatedBy: actorId,
          deletedAt: null,
        });

        savedQuestionIds.push(doc._id.toString());
        existingStems.unshift(draft.text);
      }

      return {
        item: {
          textbookId: slot.textbookId,
          textbookTitle: slot.textbookTitle,
          mediumName: slot.mediumName,
          standardName: slot.standardName,
          subjectName: slot.subjectName,
          chapterId: slot.chapterId,
          chapterName: slot.chapterName,
          topicId: slot.topicId,
          topicName: slot.topicName,
          difficultyName: slot.difficultyName,
          bloomName: slot.bloomName,
          requested: slot.count,
          saved: savedQuestionIds.length,
          skippedDuplicates,
          savedQuestionIds,
          error: '',
        },
        generatedCount: generated.questions.length,
        provider: generated.provider,
        model: generated.model,
      };
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : 'Slot generation failed.';
      return {
        item: {
          textbookId: slot.textbookId,
          textbookTitle: slot.textbookTitle,
          mediumName: slot.mediumName,
          standardName: slot.standardName,
          subjectName: slot.subjectName,
          chapterId: slot.chapterId,
          chapterName: slot.chapterName,
          topicId: slot.topicId,
          topicName: slot.topicName,
          difficultyName: slot.difficultyName,
          bloomName: slot.bloomName,
          requested: slot.count,
          saved: 0,
          skippedDuplicates: 0,
          savedQuestionIds: [],
          error: msg,
        },
        generatedCount: 0,
        provider: '',
        model: '',
      };
    }
  }

  private async ensureConfig(
    tenantId: Types.ObjectId,
  ): Promise<AutoMcqConfigDocument> {
    let doc = await this.configModel.findOne({ tenantId }).exec();
    if (!doc) {
      doc = await this.configModel.create({ tenantId });
    }
    return doc;
  }

  private async findMcqQuestionType(
    tenantId: Types.ObjectId,
  ): Promise<{ _id: Types.ObjectId; name: string } | null> {
    const types = await this.questionTypeModel
      .find({ tenantId, status: 'active', deletedAt: null })
      .select('name order')
      .sort({ order: 1, _id: 1 })
      .lean<Array<{ _id: Types.ObjectId; name: string }>>()
      .exec();

    return (
      types.find((qt) => classifyQuestionFormat(qt.name) === 'mcq') ?? null
    );
  }

  private async diagnoseNoMaterials(
    tenantId: Types.ObjectId,
    inputs: Awaited<ReturnType<AutoMcqService['loadPlanningInputs']>>,
    matchedSubjectCount: number,
  ): Promise<string> {
    if (inputs.difficulties.length === 0) {
      return 'No active Difficulty Levels found in Masters.';
    }

    if (inputs.textbooks.length === 0) {
      const allBooks = await this.textbookModel
        .find({
          deletedAt: null,
          $or: [{ scope: 'platform' }, { scope: 'school', tenantId }],
        })
        .select('ingestionStatus chunkCount')
        .lean<Array<{ ingestionStatus: string; chunkCount: number }>>()
        .exec();

      if (allBooks.length === 0) {
        return 'No textbooks uploaded yet. Upload and index a PDF in Textbooks & PDFs first.';
      }

      const processingCount = allBooks.filter(
        (b) =>
          b.ingestionStatus === 'queued' ||
          b.ingestionStatus === 'extracting' ||
          b.ingestionStatus === 'ocr_processing' ||
          b.ingestionStatus === 'embedding',
      ).length;
      const failedCount = allBooks.filter(
        (b) => b.ingestionStatus === 'failed',
      ).length;
      const zeroChunkCount = allBooks.filter(
        (b) => b.ingestionStatus === 'ready' && b.chunkCount === 0,
      ).length;

      return `Found ${allBooks.length} uploaded textbook(s), but 0 are ready with indexed chunks (${processingCount} processing, ${failedCount} failed, ${zeroChunkCount} empty). Open Textbooks & PDFs to check status or Re-index.`;
    }

    if (matchedSubjectCount > 0) {
      return `Matched ${matchedSubjectCount} active Subject(s) to ready textbook(s), but 0 active Chapters exist under those Subjects in Masters -> Chapters.`;
    }

    const previewBooks = inputs.textbooks
      .slice(0, 3)
      .map(
        (b) =>
          `"${b.title}" (${b.language}, Std ${b.standardOrder}, ${b.subjectName})`,
      )
      .join('; ');

    return `Found ${inputs.textbooks.length} ready textbook(s) [${previewBooks}], but none matched your active Medium (language) / Standard (1-12) / Subject / Scope setup.`;
  }

  private async countTodaySaved(tenantId: Types.ObjectId): Promise<number> {
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);

    const rows = await this.runLogModel
      .aggregate<{ total: number }>([
        { $match: { tenantId, startedAt: { $gte: startOfDay } } },
        { $group: { _id: null, total: { $sum: '$savedCount' } } },
      ])
      .exec();

    return rows[0]?.total ?? 0;
  }

  private async recordSkippedRunIfChanged(
    tenantId: Types.ObjectId,
    startedAt: Date,
    trigger: AutoMcqTrigger,
    status: AutoMcqRunStatus,
    requestedCount: number,
    message: string,
  ): Promise<AutoMcqRunLogRecord> {
    const latest = await this.runLogModel
      .findOne({ tenantId })
      .sort({ startedAt: -1 })
      .exec();

    if (
      latest &&
      latest.status === status &&
      startedAt.getTime() - latest.startedAt.getTime() < 60 * 60_000
    ) {
      return this.toRunRecord(latest);
    }

    return this.recordSkippedRun(
      tenantId,
      startedAt,
      trigger,
      status,
      requestedCount,
      message,
    );
  }

  private async recordSkippedRun(
    tenantId: Types.ObjectId,
    startedAt: Date,
    trigger: AutoMcqTrigger,
    status: AutoMcqRunStatus,
    requestedCount: number,
    message: string,
  ): Promise<AutoMcqRunLogRecord> {
    const doc = await this.runLogModel.create({
      tenantId,
      startedAt,
      finishedAt: new Date(),
      trigger,
      status,
      aiProvider: '',
      aiModel: '',
      requestedCount,
      generatedCount: 0,
      duplicateSkippedCount: 0,
      savedCount: 0,
      itemsBreakdown: [],
      errorMessage: message,
    });
    return this.toRunRecord(doc);
  }

  private async loadPlanningInputs(
    tenantId: Types.ObjectId,
    config: AutoMcqConfigDocument,
    mcqTypeId?: Types.ObjectId,
  ) {
    const [
      textbooks,
      mediums,
      standards,
      subjects,
      chapters,
      topics,
      difficulties,
      blooms,
      counts,
    ] = await Promise.all([
      this.textbookModel
        .find({
          deletedAt: null,
          ingestionStatus: 'ready',
          chunkCount: { $gt: 0 },
          $or: [{ scope: 'platform' }, { scope: 'school', tenantId }],
        })
        .select(
          'title language standardOrder subjectName subjectKey chaptersMap',
        )
        .sort({ scope: -1, updatedAt: -1 })
        .lean<
          Array<{
            _id: Types.ObjectId;
            title: string;
            language: 'en' | 'gu';
            standardOrder: number;
            subjectName: string;
            subjectKey: string;
            chaptersMap: Array<{
              chapterOrder: number;
              title: string;
              equivalenceKey: string | null;
              startPage: number;
              endPage: number;
            }>;
          }>
        >()
        .exec(),
      this.mediumModel
        .find({ tenantId, status: 'active', deletedAt: null })
        .select('name code')
        .sort({ name: 1 })
        .lean<
          Array<{ _id: Types.ObjectId; name: string; code?: string | null }>
        >()
        .exec(),
      this.standardModel
        .find({ tenantId, status: 'active', deletedAt: null })
        .select('name mediumId order equivalenceKey')
        .sort({ order: 1, name: 1 })
        .lean<
          Array<{
            _id: Types.ObjectId;
            name: string;
            mediumId: Types.ObjectId;
            order: number;
            equivalenceKey?: string | null;
          }>
        >()
        .exec(),
      this.subjectModel
        .find({ tenantId, status: 'active', deletedAt: null })
        .select('name nameKey standardId order')
        .sort({ order: 1, name: 1 })
        .lean<
          Array<{
            _id: Types.ObjectId;
            name: string;
            nameKey: string;
            standardId: Types.ObjectId;
            order: number;
          }>
        >()
        .exec(),
      this.chapterModel
        .find({ tenantId, status: 'active', deletedAt: null })
        .select('name subjectId order equivalenceKey')
        .sort({ order: 1, name: 1 })
        .lean<
          Array<{
            _id: Types.ObjectId;
            name: string;
            subjectId: Types.ObjectId;
            order: number;
            equivalenceKey: string | null;
          }>
        >()
        .exec(),
      this.topicModel
        .find({ tenantId, status: 'active', deletedAt: null })
        .select('name chapterId order')
        .sort({ order: 1, name: 1 })
        .lean<
          Array<{
            _id: Types.ObjectId;
            name: string;
            chapterId: Types.ObjectId;
            order: number;
          }>
        >()
        .exec(),
      this.difficultyLevelModel
        .find({ tenantId, status: 'active', deletedAt: null })
        .select('name order')
        .sort({ order: 1 })
        .lean<Array<{ _id: Types.ObjectId; name: string; order: number }>>()
        .exec(),
      this.bloomLevelModel
        .find({ tenantId, status: 'active', deletedAt: null })
        .select('name order')
        .sort({ order: 1 })
        .lean<Array<{ _id: Types.ObjectId; name: string; order: number }>>()
        .exec(),
      this.questionModel
        .aggregate<{
          _id: {
            chapterId: Types.ObjectId;
            topicId: Types.ObjectId | null;
            difficultyLevelId: Types.ObjectId;
            bloomLevelId: Types.ObjectId | null;
          };
          count: number;
        }>([
          {
            $match: {
              tenantId,
              deletedAt: null,
              ...(mcqTypeId ? { questionTypeId: mcqTypeId } : {}),
            },
          },
          {
            $group: {
              _id: {
                chapterId: '$chapterId',
                topicId: '$topicId',
                difficultyLevelId: '$difficultyLevelId',
                bloomLevelId: '$bloomLevelId',
              },
              count: { $sum: 1 },
            },
          },
        ])
        .exec(),
    ]);

    const mappedTextbooks: PlannerTextbook[] = textbooks.map((b) => ({
      id: b._id.toString(),
      title: b.title,
      language: b.language,
      standardOrder: b.standardOrder,
      subjectName: b.subjectName,
      subjectKey: b.subjectKey,
      chaptersMap: b.chaptersMap ?? [],
    }));
    const mappedMediums: PlannerMedium[] = mediums.map((m) => ({
      id: m._id.toString(),
      name: m.name,
      language: inferLanguageFromMedium(m.name, m.code),
    }));
    const mappedStandards: PlannerStandard[] = standards.map((s) => ({
      id: s._id.toString(),
      name: s.name,
      mediumId: s.mediumId.toString(),
      order: s.order,
      equivalenceKey: s.equivalenceKey ?? null,
    }));
    const mappedSubjects: PlannerSubject[] = subjects.map((s) => ({
      id: s._id.toString(),
      name: s.name,
      nameKey: s.nameKey,
      standardId: s.standardId.toString(),
      order: s.order,
    }));
    const mappedChapters: PlannerChapter[] = chapters.map((c) => ({
      id: c._id.toString(),
      name: c.name,
      subjectId: c.subjectId.toString(),
      order: c.order,
      equivalenceKey: c.equivalenceKey ?? null,
    }));
    const mappedTopics: PlannerTopic[] = topics.map((t) => ({
      id: t._id.toString(),
      name: t.name,
      chapterId: t.chapterId.toString(),
      order: t.order,
    }));
    const mappedDifficulties: PlannerTaxonomyOption[] = difficulties.map(
      (d) => ({
        id: d._id.toString(),
        name: d.name,
        order: d.order,
      }),
    );
    const mappedBlooms: PlannerTaxonomyOption[] = blooms.map((b) => ({
      id: b._id.toString(),
      name: b.name,
      order: b.order,
    }));
    const existingCounts: ExistingQuestionBucket[] = counts.map((c) => ({
      chapterId: c._id.chapterId.toString(),
      topicId: c._id.topicId?.toString() ?? null,
      difficultyLevelId: c._id.difficultyLevelId.toString(),
      bloomLevelId: c._id.bloomLevelId?.toString() ?? null,
      count: c.count,
    }));

    return {
      textbooks: mappedTextbooks,
      mediums: mappedMediums,
      standards: mappedStandards,
      subjects: mappedSubjects,
      chapters: mappedChapters,
      topics: mappedTopics,
      difficulties: mappedDifficulties,
      blooms: mappedBlooms,
      difficultyWeights: config.difficultyWeights.map((w) => ({
        id: w.difficultyLevelId.toString(),
        weight: w.weight,
      })),
      bloomWeights: config.bloomWeights.map((w) => ({
        id: w.bloomLevelId.toString(),
        weight: w.weight,
      })),
      allowedMediumIds: config.mediumIds.map((id) => id.toString()),
      allowedStandardIds: config.standardIds.map((id) => id.toString()),
      allowedSubjectIds: config.subjectIds.map((id) => id.toString()),
      existingCounts,
    };
  }

  private toConfigRecord(doc: AutoMcqConfigDocument): AutoMcqConfigRecord {
    const nextEligibleAt =
      doc.enabled && doc.lastSuccessAt
        ? new Date(
            doc.lastSuccessAt.getTime() + doc.intervalMinutes * 60_000,
          ).toISOString()
        : null;

    return {
      id: doc._id.toString(),
      enabled: doc.enabled,
      questionsPerRun: doc.questionsPerRun,
      intervalMinutes: doc.intervalMinutes,
      dailyCap: doc.dailyCap,
      defaultStatus: doc.defaultStatus,
      mediumIds: doc.mediumIds.map((id) => id.toString()),
      standardIds: doc.standardIds.map((id) => id.toString()),
      subjectIds: doc.subjectIds.map((id) => id.toString()),
      difficultyWeights: doc.difficultyWeights.map((w) => ({
        id: w.difficultyLevelId.toString(),
        weight: w.weight,
      })),
      bloomWeights: doc.bloomWeights.map((w) => ({
        id: w.bloomLevelId.toString(),
        weight: w.weight,
      })),
      customInstructions: doc.customInstructions,
      lastRunAt: doc.lastRunAt?.toISOString() ?? null,
      lastSuccessAt: doc.lastSuccessAt?.toISOString() ?? null,
      nextEligibleAt,
      cursorIndex: doc.cursorIndex,
    };
  }

  private toRunRecord(doc: AutoMcqRunLogDocument): AutoMcqRunLogRecord {
    return {
      id: doc._id.toString(),
      startedAt: doc.startedAt.toISOString(),
      finishedAt: doc.finishedAt.toISOString(),
      trigger: doc.trigger,
      status: doc.status,
      aiProvider: doc.aiProvider,
      aiModel: doc.aiModel,
      requestedCount: doc.requestedCount,
      generatedCount: doc.generatedCount,
      duplicateSkippedCount: doc.duplicateSkippedCount,
      savedCount: doc.savedCount,
      itemsBreakdown: doc.itemsBreakdown.map((item) => ({
        textbookId: item.textbookId,
        textbookTitle: item.textbookTitle,
        mediumName: item.mediumName,
        standardName: item.standardName,
        subjectName: item.subjectName,
        chapterId: item.chapterId,
        chapterName: item.chapterName,
        topicId: item.topicId,
        topicName: item.topicName,
        difficultyName: item.difficultyName,
        bloomName: item.bloomName,
        requested: item.requested,
        saved: item.saved,
        skippedDuplicates: item.skippedDuplicates,
        savedQuestionIds: [...item.savedQuestionIds],
        error: item.error,
      })),
      errorMessage: doc.errorMessage,
    };
  }

  private tenantScope(auth: AuthIdentity): Types.ObjectId {
    if (!auth.tenantId) {
      throw new UnauthorizedException('School scope is missing.');
    }
    return new Types.ObjectId(auth.tenantId);
  }
}
