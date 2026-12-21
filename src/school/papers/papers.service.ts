import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Types, type Model, type QueryFilter } from 'mongoose';
import type { AuthIdentity } from '../../auth/auth.types.js';
import {
  Blueprint,
  type BlueprintDocument,
  type BlueprintRule,
} from '../../schemas/blueprint.schema.js';
import { BloomLevel } from '../../schemas/bloom-level.schema.js';
import { Chapter } from '../../schemas/chapter.schema.js';
import { DifficultyLevel } from '../../schemas/difficulty-level.schema.js';
import { ExamType } from '../../schemas/exam-type.schema.js';
import {
  GeneratedPaper,
  type GeneratedPaperDocument,
  type PaperHeaderConfig,
  type PaperQuestionItem,
} from '../../schemas/generated-paper.schema.js';
import { Medium } from '../../schemas/medium.schema.js';
import { QuestionType } from '../../schemas/question-type.schema.js';
import {
  Question,
  type QuestionLanguage,
} from '../../schemas/question.schema.js';
import { Standard } from '../../schemas/standard.schema.js';
import { Subject } from '../../schemas/subject.schema.js';
import { Tenant } from '../../schemas/tenant.schema.js';
import { User } from '../../schemas/user.schema.js';
import { inferLanguageFromMedium } from '../shared/bilingual.utils.js';
import type {
  GeneratePaperDto,
  ListPapersQueryDto,
  RegeneratePaperDto,
  SwapPaperSlotDto,
  UpdatePaperDto,
} from './dto/paper.dto.js';
import {
  assemblePaperSections,
  type AssemblerRuleSpec,
  buildOrAlternativeFromCandidate,
  buildPaperItemFromCandidate,
  buildPaperSets,
  type CandidateQuestionRecord,
  renumberSectionItems,
} from './paper-assembler.js';
import type {
  GeneratedPaperRecord,
  PaperListItem,
  PaperSchoolBranding,
  PapersPage,
  PapersSummary,
  SwapCandidateItem,
} from './papers.types.js';

@Injectable()
export class PapersService {
  constructor(
    @InjectModel(GeneratedPaper.name)
    private readonly paperModel: Model<GeneratedPaper>,
    @InjectModel(Blueprint.name)
    private readonly blueprintModel: Model<Blueprint>,
    @InjectModel(Question.name)
    private readonly questionModel: Model<Question>,
    @InjectModel(Tenant.name)
    private readonly tenantModel: Model<Tenant>,
    @InjectModel(ExamType.name)
    private readonly examTypeModel: Model<ExamType>,
    @InjectModel(Medium.name)
    private readonly mediumModel: Model<Medium>,
    @InjectModel(Standard.name)
    private readonly standardModel: Model<Standard>,
    @InjectModel(Subject.name)
    private readonly subjectModel: Model<Subject>,
    @InjectModel(Chapter.name)
    private readonly chapterModel: Model<Chapter>,
    @InjectModel(QuestionType.name)
    private readonly questionTypeModel: Model<QuestionType>,
    @InjectModel(DifficultyLevel.name)
    private readonly difficultyModel: Model<DifficultyLevel>,
    @InjectModel(BloomLevel.name)
    private readonly bloomModel: Model<BloomLevel>,
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
  ) {}

  async list(
    auth: AuthIdentity,
    query: ListPapersQueryDto,
  ): Promise<PapersPage> {
    const tenantId = this.tenantScope(auth);
    const filter: QueryFilter<GeneratedPaper> = { tenantId, deletedAt: null };

    if (query.search) {
      const rx = new RegExp(escapeRegex(query.search), 'i');

      filter.$or = [{ title: rx }, { paperCode: rx }, { subjectName: rx }];
    }

    if (query.examCategory) filter.examCategory = query.examCategory;
    if (query.examBoardOrTrack)
      filter.examBoardOrTrack = query.examBoardOrTrack;
    if (query.blueprintId)
      filter.blueprintId = new Types.ObjectId(query.blueprintId);
    if (query.subjectId) filter.subjectId = new Types.ObjectId(query.subjectId);
    if (query.status) filter.status = query.status;

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const [docs, total, summary] = await Promise.all([
      this.paperModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .exec(),
      this.paperModel.countDocuments(filter).exec(),
      this.buildSummary(tenantId),
    ]);

    return {
      items: docs.map((doc) => this.toListItem(doc)),
      total,
      page,
      pageSize,
      summary,
    };
  }

  async getById(auth: AuthIdentity, id: string): Promise<GeneratedPaperRecord> {
    const tenantId = this.tenantScope(auth);
    const doc = await this.findPaperOrThrow(tenantId, id);

    return this.toRecord(tenantId, doc);
  }

  async generate(
    auth: AuthIdentity,
    dto: GeneratePaperDto,
  ): Promise<GeneratedPaperRecord> {
    const tenantId = this.tenantScope(auth);
    const userId = this.actorObjectId(auth);

    const blueprint = await this.blueprintModel
      .findOne({
        _id: new Types.ObjectId(dto.blueprintId),
        tenantId,
        deletedAt: null,
      })
      .exec();

    if (!blueprint) {
      throw new NotFoundException('Blueprint not found.');
    }

    if (blueprint.status !== 'active') {
      throw new BadRequestException(
        'Only Active blueprints can be used to generate papers. Activate the blueprint first.',
      );
    }

    const [examType, medium, standard, primarySubject, tenant] =
      await Promise.all([
        this.examTypeModel.findById(blueprint.examTypeId).lean().exec(),
        this.mediumModel.findById(blueprint.mediumId).lean().exec(),
        this.standardModel.findById(blueprint.standardId).lean().exec(),
        this.subjectModel.findById(blueprint.subjectId).lean().exec(),
        this.tenantModel.findById(tenantId).lean().exec(),
      ]);

    const recentUsedIds = await this.loadRecentUsedQuestionIds(
      tenantId,
      blueprint._id,
      dto.excludeRecentPapersCount ?? 3,
    );

    const specs = await this.buildAssemblerSpecs(tenantId, blueprint, medium);
    const { sections, warnings } = assemblePaperSections(specs, recentUsedIds);
    const sets = buildPaperSets(
      sections,
      dto.setCount ?? 1,
      dto.shuffleOptions ?? false,
    );

    const defaultLayout =
      blueprint.examCategory === 'competitive' ? 'two_column' : 'single_column';

    const headerConfig: PaperHeaderConfig = {
      schoolName:
        dto.headerConfig?.schoolName?.trim() || tenant?.name || 'School Exam',
      subtitle:
        dto.headerConfig?.subtitle?.trim() ||
        `${examType?.name ?? 'Examination'} · ${standard?.name ?? ''} · ${primarySubject?.name ?? ''}`.trim(),
      showLogo: dto.headerConfig?.showLogo ?? true,
      watermarkText:
        dto.headerConfig?.watermarkText?.trim() ?? (tenant?.name || ''),
      showExamDate: dto.headerConfig?.showExamDate ?? true,
      showStudentMetaBox: dto.headerConfig?.showStudentMetaBox ?? true,
    };

    const paperCode = `PG-${new Date().getFullYear()}-${randomUUID().slice(0, 6).toUpperCase()}`;

    const doc = await this.paperModel.create({
      tenantId,
      blueprintId: blueprint._id,
      title:
        dto.title?.trim() || `${blueprint.name} (${examType?.name ?? 'Exam'})`,
      paperCode,
      examDate: dto.examDate ? new Date(dto.examDate) : null,
      batchOrShift: dto.batchOrShift?.trim() ?? '',
      examCategory: blueprint.examCategory,
      examBoardOrTrack: blueprint.examBoardOrTrack,
      examTypeId: blueprint.examTypeId,
      examTypeName: examType?.name ?? 'Exam',
      mediumId: blueprint.mediumId,
      mediumName: medium?.name ?? 'Medium',
      standardId: blueprint.standardId,
      standardName: standard?.name ?? 'Standard',
      subjectId: blueprint.subjectId,
      subjectName: primarySubject?.name ?? 'Subject',
      languageMode: blueprint.languageMode,
      bilingualLayout: dto.bilingualLayout ?? 'stacked',
      paperLayout: dto.paperLayout ?? defaultLayout,
      totalMarks: blueprint.totalMarks,
      passingMarks: blueprint.passingMarks,
      durationMinutes: blueprint.durationMinutes,
      headerConfig,
      instructions: [...blueprint.instructions],
      sections,
      sets,
      assemblyWarnings: warnings,
      status: 'draft',
      finalizedAt: null,
      createdBy: userId,
      updatedBy: userId,
      deletedAt: null,
    });

    return this.toRecord(tenantId, doc);
  }

  async update(
    auth: AuthIdentity,
    id: string,
    dto: UpdatePaperDto,
  ): Promise<GeneratedPaperRecord> {
    const tenantId = this.tenantScope(auth);
    const doc = await this.findPaperOrThrow(tenantId, id);

    if (doc.status === 'finalized') {
      throw new BadRequestException(
        'Finalized papers are locked. Duplicate the paper to create an editable Draft copy.',
      );
    }

    if (dto.title !== undefined) doc.title = dto.title;
    if (dto.examDate !== undefined) {
      doc.examDate = dto.examDate ? new Date(dto.examDate) : null;
    }
    if (dto.batchOrShift !== undefined) doc.batchOrShift = dto.batchOrShift;
    if (dto.paperLayout !== undefined) doc.paperLayout = dto.paperLayout;
    if (dto.bilingualLayout !== undefined)
      doc.bilingualLayout = dto.bilingualLayout;
    if (dto.instructions !== undefined) {
      doc.instructions = dto.instructions
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    }

    if (dto.headerConfig) {
      doc.headerConfig = {
        schoolName: dto.headerConfig.schoolName ?? doc.headerConfig.schoolName,
        subtitle: dto.headerConfig.subtitle ?? doc.headerConfig.subtitle,
        showLogo: dto.headerConfig.showLogo ?? doc.headerConfig.showLogo,
        watermarkText:
          dto.headerConfig.watermarkText ?? doc.headerConfig.watermarkText,
        showExamDate:
          dto.headerConfig.showExamDate ?? doc.headerConfig.showExamDate,
        showStudentMetaBox:
          dto.headerConfig.showStudentMetaBox ??
          doc.headerConfig.showStudentMetaBox,
      };
    }

    if (
      dto.reorderSectionIndex !== undefined &&
      dto.reorderSlotIds &&
      doc.sections[dto.reorderSectionIndex]
    ) {
      const targetSection = doc.sections[dto.reorderSectionIndex]!;
      const bySlot = new Map(targetSection.items.map((i) => [i.slotId, i]));
      const reordered = dto.reorderSlotIds
        .map((sid) => bySlot.get(sid))
        .filter((i): i is PaperQuestionItem => Boolean(i));

      if (reordered.length === targetSection.items.length) {
        targetSection.items = reordered;
        renumberSectionItems(doc.sections);
        doc.sets = buildPaperSets(
          doc.sections,
          doc.sets.length || 1,
          Object.keys(doc.sets[1]?.optionOrders ?? {}).length > 0,
        );
      }
    }

    if (dto.slotOptionsLayout) {
      const targetSlot = doc.sections
        .flatMap((sec) => sec.items)
        .find((item) => item.slotId === dto.slotOptionsLayout!.slotId);

      if (!targetSlot) {
        throw new NotFoundException('Paper question slot not found.');
      }

      targetSlot.optionsLayout = dto.slotOptionsLayout.optionsLayout;
      targetSlot.optionsCustomLayout =
        dto.slotOptionsLayout.optionsLayout === 'custom'
          ? {
              columns: dto.slotOptionsLayout.optionsCustomLayout?.columns ?? 3,
              columnGap:
                dto.slotOptionsLayout.optionsCustomLayout?.columnGap ?? 12,
              rowGap: dto.slotOptionsLayout.optionsCustomLayout?.rowGap ?? 4,
            }
          : null;
    }

    doc.updatedBy = this.actorObjectId(auth);
    doc.markModified('sections');
    doc.markModified('sets');
    await doc.save();

    return this.toRecord(tenantId, doc);
  }

  async getSwapCandidates(
    auth: AuthIdentity,
    paperId: string,
    slotId: string,
  ): Promise<SwapCandidateItem[]> {
    const tenantId = this.tenantScope(auth);
    const paper = await this.findPaperOrThrow(tenantId, paperId);
    const { item, rule, sectionSubjectId } = await this.locateSlotAndRule(
      tenantId,
      paper,
      slotId,
    );

    const usedInPaper = this.collectPaperQuestionIds(paper);
    const medium = await this.mediumModel
      .findById(paper.mediumId)
      .select('name code')
      .lean()
      .exec();
    const recentUsedIds = await this.loadRecentUsedQuestionIds(
      tenantId,
      paper.blueprintId,
      3,
    );

    const candidates = await this.loadCandidatesForRule(
      tenantId,
      rule,
      sectionSubjectId,
      paper.languageMode === 'bilingual' && rule.requireBilingualPair,
      medium,
    );

    return candidates
      .filter(
        (c) =>
          c.id.toString() !== item.questionId.toString() &&
          !usedInPaper.has(c.id.toString()),
      )
      .map((c) => ({
        questionId: c.id.toString(),
        text: c.text,
        chapterName: c.chapterName,
        difficultyName: c.difficultyName,
        bloomName: c.bloomName,
        language: c.language,
        hasBilingualPair: Boolean(c.pairedQuestion),
        usedInRecentPapers: recentUsedIds.has(c.id.toString()),
      }));
  }

  async swapSlot(
    auth: AuthIdentity,
    paperId: string,
    slotId: string,
    dto: SwapPaperSlotDto,
  ): Promise<GeneratedPaperRecord> {
    const tenantId = this.tenantScope(auth);
    const paper = await this.findPaperOrThrow(tenantId, paperId);

    if (paper.status === 'finalized') {
      throw new BadRequestException(
        'Cannot swap questions in a Finalized paper.',
      );
    }

    const { sectionIndex, itemIndex, item, rule, sectionSubjectId } =
      await this.locateSlotAndRule(tenantId, paper, slotId);

    const usedInPaper = this.collectPaperQuestionIds(paper);
    const medium = await this.mediumModel
      .findById(paper.mediumId)
      .select('name code')
      .lean()
      .exec();
    const candidates = await this.loadCandidatesForRule(
      tenantId,
      rule,
      sectionSubjectId,
      paper.languageMode === 'bilingual' && rule.requireBilingualPair,
      medium,
    );

    const available = candidates.filter(
      (c) => !usedInPaper.has(c.id.toString()),
    );

    let replacement: CandidateQuestionRecord | undefined;

    if (dto.replacementQuestionId) {
      replacement = available.find(
        (c) => c.id.toString() === dto.replacementQuestionId,
      );

      if (!replacement) {
        throw new BadRequestException(
          'Selected replacement question is not eligible or is already used in this paper.',
        );
      }
    } else {
      if (available.length === 0) {
        throw new BadRequestException(
          'No alternate unused questions found in Question Bank for this slot.',
        );
      }

      replacement = available[Math.floor(Math.random() * available.length)];
    }

    if (!replacement) {
      throw new BadRequestException('Unable to pick replacement question.');
    }

    if (dto.replaceOrAlternative) {
      if (!item.orAlternative) {
        throw new BadRequestException(
          'This slot does not have an Internal OR alternative question.',
        );
      }

      item.orAlternative = buildOrAlternativeFromCandidate(replacement);
    } else {
      paper.sections[sectionIndex]!.items[itemIndex] =
        buildPaperItemFromCandidate(item, replacement);
    }

    paper.updatedBy = this.actorObjectId(auth);
    paper.markModified('sections');
    await paper.save();

    return this.toRecord(tenantId, paper);
  }

  async regenerate(
    auth: AuthIdentity,
    paperId: string,
    dto: RegeneratePaperDto,
  ): Promise<GeneratedPaperRecord> {
    const tenantId = this.tenantScope(auth);
    const paper = await this.findPaperOrThrow(tenantId, paperId);

    if (paper.status === 'finalized') {
      throw new BadRequestException(
        'Finalized papers cannot be regenerated. Duplicate it as a new draft instead.',
      );
    }

    const blueprint = await this.blueprintModel
      .findOne({ _id: paper.blueprintId, tenantId, deletedAt: null })
      .exec();

    if (!blueprint) {
      throw new NotFoundException('Source Blueprint no longer exists.');
    }

    const medium = await this.mediumModel
      .findById(blueprint.mediumId)
      .select('name code')
      .lean()
      .exec();
    const recentUsedIds = await this.loadRecentUsedQuestionIds(
      tenantId,
      blueprint._id,
      dto.excludeRecentPapersCount ?? 3,
      paper._id,
    );

    const specs = await this.buildAssemblerSpecs(tenantId, blueprint, medium);
    const { sections, warnings } = assemblePaperSections(specs, recentUsedIds);
    const sets = buildPaperSets(
      sections,
      dto.setCount ?? Math.max(1, paper.sets.length),
      dto.shuffleOptions ??
        Object.keys(paper.sets[1]?.optionOrders ?? {}).length > 0,
    );

    paper.sections = sections;
    paper.sets = sets;
    paper.assemblyWarnings = warnings;
    paper.updatedBy = this.actorObjectId(auth);
    paper.markModified('sections');
    paper.markModified('sets');
    await paper.save();

    return this.toRecord(tenantId, paper);
  }

  async finalize(
    auth: AuthIdentity,
    paperId: string,
  ): Promise<GeneratedPaperRecord> {
    const tenantId = this.tenantScope(auth);
    const paper = await this.findPaperOrThrow(tenantId, paperId);

    if (paper.status === 'finalized') {
      return this.toRecord(tenantId, paper);
    }

    paper.status = 'finalized';
    paper.finalizedAt = new Date();
    paper.updatedBy = this.actorObjectId(auth);
    await paper.save();

    await this.blueprintModel
      .updateOne(
        { _id: paper.blueprintId, tenantId },
        { $inc: { usageCount: 1 } },
      )
      .exec();

    return this.toRecord(tenantId, paper);
  }

  async duplicate(
    auth: AuthIdentity,
    paperId: string,
  ): Promise<GeneratedPaperRecord> {
    const tenantId = this.tenantScope(auth);
    const source = await this.findPaperOrThrow(tenantId, paperId);

    return this.generate(auth, {
      blueprintId: source.blueprintId.toString(),
      title: `${source.title} (Copy)`,
      batchOrShift: source.batchOrShift || undefined,
      excludeRecentPapersCount: 3,
      setCount: Math.max(1, source.sets.length),
      shuffleOptions:
        Object.keys(source.sets[1]?.optionOrders ?? {}).length > 0,
      paperLayout: source.paperLayout,
      bilingualLayout: source.bilingualLayout,
      headerConfig: {
        schoolName: source.headerConfig.schoolName,
        subtitle: source.headerConfig.subtitle,
        showLogo: source.headerConfig.showLogo,
        watermarkText: source.headerConfig.watermarkText,
        showExamDate: source.headerConfig.showExamDate,
        showStudentMetaBox: source.headerConfig.showStudentMetaBox,
      },
    });
  }

  async softDelete(auth: AuthIdentity, id: string): Promise<void> {
    const tenantId = this.tenantScope(auth);
    const paper = await this.findPaperOrThrow(tenantId, id);

    paper.deletedAt = new Date();
    paper.updatedBy = this.actorObjectId(auth);
    await paper.save();
  }

  private async locateSlotAndRule(
    tenantId: Types.ObjectId,
    paper: GeneratedPaperDocument,
    slotId: string,
  ): Promise<{
    sectionIndex: number;
    itemIndex: number;
    item: PaperQuestionItem;
    rule: BlueprintRule;
    sectionSubjectId: Types.ObjectId;
  }> {
    let sectionIndex = -1;
    let itemIndex = -1;
    let foundItem: PaperQuestionItem | null = null;

    for (let sIdx = 0; sIdx < paper.sections.length; sIdx += 1) {
      const sec = paper.sections[sIdx]!;
      const idx = sec.items.findIndex((i) => i.slotId === slotId);

      if (idx !== -1) {
        sectionIndex = sIdx;
        itemIndex = idx;
        foundItem = sec.items[idx]!;
        break;
      }
    }

    if (!foundItem) {
      throw new NotFoundException('Paper question slot not found.');
    }

    const blueprint = await this.blueprintModel
      .findOne({ _id: paper.blueprintId, tenantId, deletedAt: null })
      .exec();

    if (!blueprint) {
      throw new NotFoundException('Source Blueprint no longer exists.');
    }

    const bpSec =
      blueprint.sections[sectionIndex] ??
      blueprint.sections.find((s) =>
        s.rules.some((r) => r.ruleId === foundItem.ruleId),
      );
    const rule = bpSec?.rules.find((r) => r.ruleId === foundItem.ruleId);

    if (!bpSec || !rule) {
      throw new NotFoundException('Matching blueprint rule not found.');
    }

    return {
      sectionIndex,
      itemIndex,
      item: foundItem,
      rule,
      sectionSubjectId: bpSec.subjectId ?? blueprint.subjectId,
    };
  }

  private collectPaperQuestionIds(paper: GeneratedPaperDocument): Set<string> {
    const ids = new Set<string>();

    for (const sec of paper.sections) {
      for (const item of sec.items) {
        ids.add(item.questionId.toString());
        if (item.orAlternative) {
          ids.add(item.orAlternative.questionId.toString());
        }
      }
    }

    return ids;
  }

  private async loadRecentUsedQuestionIds(
    tenantId: Types.ObjectId,
    blueprintId: Types.ObjectId,
    limit: number,
    excludePaperId?: Types.ObjectId,
  ): Promise<Set<string>> {
    if (limit <= 0) {
      return new Set();
    }

    const filter: QueryFilter<GeneratedPaper> = {
      tenantId,
      blueprintId,
      deletedAt: null,
    };

    if (excludePaperId) {
      filter._id = { $ne: excludePaperId };
    }

    const recentPapers = await this.paperModel
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .select(
        'sections.items.questionId sections.items.orAlternative.questionId',
      )
      .lean()
      .exec();

    const ids = new Set<string>();

    for (const p of recentPapers) {
      for (const sec of p.sections ?? []) {
        for (const item of sec.items ?? []) {
          ids.add(item.questionId.toString());
          if (item.orAlternative?.questionId) {
            ids.add(item.orAlternative.questionId.toString());
          }
        }
      }
    }

    return ids;
  }

  private async buildAssemblerSpecs(
    tenantId: Types.ObjectId,
    blueprint: BlueprintDocument,
    medium: { name?: string; code?: string | null } | null,
  ): Promise<AssemblerRuleSpec[]> {
    const subjectIds = Array.from(
      new Set([
        blueprint.subjectId,
        ...blueprint.sections
          .map((s) => s.subjectId)
          .filter((id): id is Types.ObjectId => id !== null),
      ]),
    );

    const [subjects, questionTypes] = await Promise.all([
      this.subjectModel
        .find({ _id: { $in: subjectIds }, tenantId })
        .select('name')
        .lean()
        .exec(),
      this.questionTypeModel
        .find({ tenantId, deletedAt: null })
        .select('name')
        .lean()
        .exec(),
    ]);

    const subjectNames = new Map(
      subjects.map((s) => [s._id.toString(), s.name]),
    );
    const typeNames = new Map(
      questionTypes.map((qt) => [qt._id.toString(), qt.name]),
    );
    const specs: AssemblerRuleSpec[] = [];

    for (let sIdx = 0; sIdx < blueprint.sections.length; sIdx += 1) {
      const sec = blueprint.sections[sIdx]!;
      const effSubjectId = sec.subjectId ?? blueprint.subjectId;
      const effSubjectName =
        subjectNames.get(effSubjectId.toString()) ?? 'Subject';

      for (const rule of sec.rules) {
        const candidates = await this.loadCandidatesForRule(
          tenantId,
          rule,
          effSubjectId,
          blueprint.languageMode === 'bilingual' && rule.requireBilingualPair,
          medium,
        );

        specs.push({
          sectionIndex: sIdx,
          sectionKey: sec.sectionKey,
          sectionTitle: sec.title,
          sectionInstructions: sec.instructions,
          sectionOrder: sec.order,
          sectionSubjectName: effSubjectName,
          choiceMode: sec.choiceMode,
          ruleId: rule.ruleId,
          ruleOrder: rule.order,
          questionTypeName:
            typeNames.get(rule.questionTypeId.toString()) ?? 'Question',
          questionCount: rule.questionCount,
          marksPerQuestion: rule.marksPerQuestion,
          negativeMarksPerQuestion: rule.negativeMarksPerQuestion ?? 0,
          partialMarking: rule.partialMarking ?? false,
          hasInternalOr: rule.hasInternalOr ?? false,
          candidates,
        });
      }
    }

    return specs;
  }

  private async loadCandidatesForRule(
    tenantId: Types.ObjectId,
    rule: BlueprintRule,
    subjectId: Types.ObjectId,
    requireBilingualPair: boolean,
    medium: { name?: string; code?: string | null } | null,
  ): Promise<CandidateQuestionRecord[]> {
    const scopedChapterDocs =
      rule.chapterIds.length > 0
        ? await this.chapterModel
            .find({ _id: { $in: rule.chapterIds }, tenantId, deletedAt: null })
            .select('_id name')
            .lean()
            .exec()
        : await this.chapterModel
            .find({ subjectId, tenantId, deletedAt: null })
            .select('_id name')
            .lean()
            .exec();

    if (scopedChapterDocs.length === 0) {
      return [];
    }

    const chapterMap = new Map(
      scopedChapterDocs.map((c) => [c._id.toString(), c.name]),
    );

    const filter: QueryFilter<Question> = {
      tenantId,
      chapterId: { $in: scopedChapterDocs.map((c) => c._id) },
      questionTypeId: rule.questionTypeId,
      status: 'active',
      deletedAt: null,
    };

    if (rule.topicIds.length > 0) {
      filter.topicId = { $in: rule.topicIds };
    }

    if (rule.difficultyLevelId) {
      filter.difficultyLevelId = rule.difficultyLevelId;
    }

    if (rule.bloomLevelId) {
      filter.bloomLevelId = rule.bloomLevelId;
    }

    if (requireBilingualPair) {
      filter.translationGroupId = { $ne: null };
    }

    const [questions, diffs, blooms] = await Promise.all([
      this.questionModel.find(filter).lean().exec(),
      this.difficultyModel
        .find({ tenantId, deletedAt: null })
        .select('name')
        .lean()
        .exec(),
      this.bloomModel
        .find({ tenantId, deletedAt: null })
        .select('name')
        .lean()
        .exec(),
    ]);

    const diffNames = new Map(diffs.map((d) => [d._id.toString(), d.name]));
    const bloomNames = new Map(blooms.map((b) => [b._id.toString(), b.name]));

    let pairedByGroup = new Map<
      string,
      {
        _id: Types.ObjectId;
        language: QuestionLanguage;
        text: string;
        options: Array<{
          key: string;
          text: string;
          isCorrect: boolean;
          figureUrl?: string | null;
          figureSvg?: string | null;
        }>;
        answer: string;
        explanation: string;
        figureUrl?: string | null;
        figureSvg?: string | null;
      }
    >();

    if (requireBilingualPair && questions.length > 0) {
      const sourceLang = inferLanguageFromMedium(
        medium?.name ?? '',
        medium?.code,
      );
      const targetLang: QuestionLanguage = sourceLang === 'gu' ? 'en' : 'gu';
      const groupIds = Array.from(
        new Set(
          questions
            .map((q) => q.translationGroupId)
            .filter((g): g is Types.ObjectId => g !== null),
        ),
      );

      if (groupIds.length > 0) {
        const pairs = await this.questionModel
          .find({
            tenantId,
            translationGroupId: { $in: groupIds },
            language: targetLang,
            status: 'active',
            deletedAt: null,
          })
          .lean()
          .exec();

        pairedByGroup = new Map(
          pairs
            .filter((p) => p.translationGroupId !== null)
            .map((p) => [p.translationGroupId!.toString(), p]),
        );
      }
    }

    const results: CandidateQuestionRecord[] = [];

    for (const q of questions) {
      const groupKey = q.translationGroupId?.toString() ?? null;
      const paired = groupKey ? (pairedByGroup.get(groupKey) ?? null) : null;

      if (requireBilingualPair && !paired) {
        continue;
      }

      results.push({
        id: q._id,
        chapterId: q.chapterId.toString(),
        chapterName: chapterMap.get(q.chapterId.toString()) ?? 'Chapter',
        difficultyName:
          diffNames.get(q.difficultyLevelId.toString()) ?? 'Medium',
        bloomName: q.bloomLevelId
          ? (bloomNames.get(q.bloomLevelId.toString()) ?? '')
          : '',
        language: q.language,
        translationGroupId: groupKey,
        text: q.text,
        options: cloneOptionSnapshots(q.options),
        answer: q.answer,
        explanation: q.explanation,
        figureUrl: q.figureUrl ?? null,
        figureSvg: q.figureSvg ?? null,
        pairedQuestion: paired
          ? {
              id: paired._id,
              language: paired.language,
              text: paired.text,
              options: cloneOptionSnapshots(paired.options),
              answer: paired.answer,
              explanation: paired.explanation,
              figureUrl: paired.figureUrl ?? null,
              figureSvg: paired.figureSvg ?? null,
            }
          : null,
      });
    }

    return results;
  }

  private async buildSummary(tenantId: Types.ObjectId): Promise<PapersSummary> {
    const rows = await this.paperModel
      .aggregate<{ _id: { status: string; cat: string }; count: number }>([
        { $match: { tenantId, deletedAt: null } },
        {
          $group: {
            _id: { status: '$status', cat: '$examCategory' },
            count: { $sum: 1 },
          },
        },
      ])
      .exec();

    const summary: PapersSummary = {
      total: 0,
      draft: 0,
      finalized: 0,
      competitive: 0,
      board: 0,
    };

    for (const row of rows) {
      summary.total += row.count;
      if (row._id.status === 'draft') summary.draft += row.count;
      if (row._id.status === 'finalized') summary.finalized += row.count;
      if (row._id.cat === 'competitive') summary.competitive += row.count;
      if (row._id.cat === 'board') summary.board += row.count;
    }

    return summary;
  }

  private async findPaperOrThrow(
    tenantId: Types.ObjectId,
    id: string,
  ): Promise<GeneratedPaperDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Paper not found.');
    }

    const doc = await this.paperModel
      .findOne({ _id: new Types.ObjectId(id), tenantId, deletedAt: null })
      .exec();

    if (!doc) {
      throw new NotFoundException('Paper not found.');
    }

    return doc;
  }

  private toListItem(doc: GeneratedPaperDocument): PaperListItem {
    const totalQuestions = doc.sections.reduce(
      (sum, sec) => sum + sec.items.length,
      0,
    );

    return {
      id: doc._id.toString(),
      blueprintId: doc.blueprintId.toString(),
      title: doc.title,
      paperCode: doc.paperCode,
      examDate: doc.examDate ? doc.examDate.toISOString() : null,
      batchOrShift: doc.batchOrShift,
      examCategory: doc.examCategory,
      examBoardOrTrack: doc.examBoardOrTrack,
      examTypeName: doc.examTypeName,
      mediumName: doc.mediumName,
      standardName: doc.standardName,
      subjectName: doc.subjectName,
      languageMode: doc.languageMode,
      paperLayout: doc.paperLayout,
      totalMarks: doc.totalMarks,
      durationMinutes: doc.durationMinutes,
      totalQuestions,
      setCount: Math.max(1, doc.sets.length),
      status: doc.status,
      finalizedAt: doc.finalizedAt ? doc.finalizedAt.toISOString() : null,
      createdAt:
        (
          doc as GeneratedPaperDocument & { createdAt?: Date }
        ).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  private async toRecord(
    tenantId: Types.ObjectId,
    doc: GeneratedPaperDocument,
  ): Promise<GeneratedPaperRecord> {
    const [tenant, creator] = await Promise.all([
      this.tenantModel
        .findById(tenantId)
        .select(
          '+logo name city addressLine1 addressLine2 state pincode phone email brandColor',
        )
        .lean()
        .exec(),
      doc.createdBy
        ? this.userModel.findById(doc.createdBy).select('name').lean().exec()
        : Promise.resolve(null),
    ]);

    const addressParts = [
      tenant?.addressLine1,
      tenant?.addressLine2,
      tenant?.city,
      tenant?.state,
      tenant?.pincode,
    ].filter((part): part is string => Boolean(part && part.trim() !== ''));

    const schoolBranding: PaperSchoolBranding = {
      name: tenant?.name ?? doc.headerConfig.schoolName,
      logo: tenant?.logo ?? '',
      brandColor: tenant?.brandColor ?? '#73113a',
      address: addressParts.join(', '),
      phone: tenant?.phone ?? '',
      email: tenant?.email ?? '',
    };

    const base = this.toListItem(doc);

    return {
      ...base,
      examTypeId: doc.examTypeId.toString(),
      mediumId: doc.mediumId.toString(),
      standardId: doc.standardId.toString(),
      subjectId: doc.subjectId.toString(),
      bilingualLayout: doc.bilingualLayout,
      passingMarks: doc.passingMarks,
      headerConfig: {
        schoolName: doc.headerConfig.schoolName,
        subtitle: doc.headerConfig.subtitle,
        showLogo: doc.headerConfig.showLogo,
        watermarkText: doc.headerConfig.watermarkText,
        showExamDate: doc.headerConfig.showExamDate,
        showStudentMetaBox: doc.headerConfig.showStudentMetaBox,
      },
      schoolBranding,
      instructions: [...doc.instructions],
      sections: doc.sections.map((sec) => ({
        sectionKey: sec.sectionKey,
        title: sec.title,
        instructions: sec.instructions,
        order: sec.order,
        subjectName: sec.subjectName,
        choiceMode: sec.choiceMode,
        items: sec.items.map((item) => ({
          slotId: item.slotId,
          questionNumber: item.questionNumber,
          ruleId: item.ruleId,
          questionId: item.questionId.toString(),
          secondaryQuestionId: item.secondaryQuestionId?.toString() ?? null,
          questionTypeName: item.questionTypeName,
          chapterName: item.chapterName,
          difficultyName: item.difficultyName,
          bloomName: item.bloomName,
          marks: item.marks,
          negativeMarks: item.negativeMarks,
          partialMarking: item.partialMarking,
          language: item.language,
          text: item.text,
          options: cloneOptionSnapshots(item.options),
          answer: item.answer,
          explanation: item.explanation,
          figureUrl: item.figureUrl ?? null,
          figureSvg: item.figureSvg ?? null,
          secondary: item.secondary
            ? {
                questionId: item.secondary.questionId.toString(),
                language: item.secondary.language,
                text: item.secondary.text,
                options: cloneOptionSnapshots(item.secondary.options),
                answer: item.secondary.answer,
                explanation: item.secondary.explanation,
                figureUrl: item.secondary.figureUrl ?? null,
                figureSvg: item.secondary.figureSvg ?? null,
              }
            : null,
          orAlternative: item.orAlternative
            ? {
                questionId: item.orAlternative.questionId.toString(),
                secondaryQuestionId:
                  item.orAlternative.secondaryQuestionId?.toString() ?? null,
                chapterName: item.orAlternative.chapterName,
                language: item.orAlternative.language,
                text: item.orAlternative.text,
                options: cloneOptionSnapshots(item.orAlternative.options),
                answer: item.orAlternative.answer,
                explanation: item.orAlternative.explanation,
                figureUrl: item.orAlternative.figureUrl ?? null,
                figureSvg: item.orAlternative.figureSvg ?? null,
                secondary: item.orAlternative.secondary
                  ? {
                      questionId:
                        item.orAlternative.secondary.questionId.toString(),
                      language: item.orAlternative.secondary.language,
                      text: item.orAlternative.secondary.text,
                      options: cloneOptionSnapshots(
                        item.orAlternative.secondary.options,
                      ),
                      answer: item.orAlternative.secondary.answer,
                      explanation: item.orAlternative.secondary.explanation,
                      figureUrl: item.orAlternative.secondary.figureUrl ?? null,
                      figureSvg: item.orAlternative.secondary.figureSvg ?? null,
                    }
                  : null,
              }
            : null,
          optionsLayout: item.optionsLayout ?? 'auto',
          optionsCustomLayout: item.optionsCustomLayout
            ? {
                columns: item.optionsCustomLayout.columns,
                columnGap: item.optionsCustomLayout.columnGap,
                rowGap: item.optionsCustomLayout.rowGap,
              }
            : null,
        })),
      })),
      sets: doc.sets.map((s) => ({
        setCode: s.setCode,
        slotOrder: [...s.slotOrder],
        optionOrders: s.optionOrders ?? {},
      })),
      assemblyWarnings: [...doc.assemblyWarnings],
      createdBy: doc.createdBy?.toString() ?? null,
      createdByName: creator?.name ?? null,
    };
  }

  private tenantScope(auth: AuthIdentity): Types.ObjectId {
    if (!auth.tenantId || !Types.ObjectId.isValid(auth.tenantId)) {
      throw new UnauthorizedException('School tenant context is required.');
    }

    return new Types.ObjectId(auth.tenantId);
  }

  private actorObjectId(auth: AuthIdentity): Types.ObjectId | null {
    return Types.ObjectId.isValid(auth.id) ? new Types.ObjectId(auth.id) : null;
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cloneOptionSnapshots(
  options: ReadonlyArray<{
    key: string;
    text: string;
    isCorrect: boolean;
    figureUrl?: string | null;
    figureSvg?: string | null;
  }>,
): Array<{
  key: string;
  text: string;
  isCorrect: boolean;
  figureUrl?: string | null;
  figureSvg?: string | null;
}> {
  return options.map((o) => ({
    key: o.key,
    text: o.text,
    isCorrect: o.isCorrect,
    figureUrl: o.figureUrl ?? null,
    figureSvg: o.figureSvg ?? null,
  }));
}
