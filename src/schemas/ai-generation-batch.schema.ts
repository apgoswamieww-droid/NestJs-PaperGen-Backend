import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, type HydratedDocument } from 'mongoose';
import { BloomLevel } from './bloom-level.schema.js';
import { Chapter } from './chapter.schema.js';
import { DifficultyLevel } from './difficulty-level.schema.js';
import { QuestionType } from './question-type.schema.js';
import {
  QUESTION_LANGUAGES,
  Question,
  QuestionOptionSchema,
  type QuestionLanguage,
  type QuestionOption,
} from './question.schema.js';
import { Tenant } from './tenant.schema.js';
import { Textbook } from './textbook.schema.js';
import { Topic } from './topic.schema.js';
import { User } from './user.schema.js';

export const AI_GENERATION_MODES = [
  'syllabus',
  'context',
  'variation',
  'textbook_rag',
  'figure_vision',
] as const;

export const AI_DRAFT_ITEM_STATUSES = [
  'pending',
  'saved',
  'discarded',
] as const;

export type AiGenerationMode = (typeof AI_GENERATION_MODES)[number];
export type AiDraftItemStatus = (typeof AI_DRAFT_ITEM_STATUSES)[number];
export type AiGenerationBatchDocument = HydratedDocument<AiGenerationBatch>;

@Schema({ _id: false })
export class AiDraftTranslation {
  @Prop({ required: true, trim: true })
  text: string;

  @Prop({ type: [QuestionOptionSchema], default: [] })
  options: QuestionOption[];

  @Prop({ type: String, default: '', trim: true })
  answer: string;

  @Prop({ type: String, default: '', trim: true })
  explanation: string;

  @Prop({ type: String, default: '' })
  provider: string;

  @Prop({ type: String, default: '' })
  model: string;

  @Prop({ type: String, default: null, trim: true })
  figureUrl?: string | null;

  @Prop({ type: String, default: null })
  figureSvg?: string | null;
}

export const AiDraftTranslationSchema =
  SchemaFactory.createForClass(AiDraftTranslation);

@Schema({ _id: false })
export class AiGeneratedDraftItem {
  @Prop({ required: true, trim: true })
  draftId: string;

  @Prop({ required: true, trim: true })
  text: string;

  @Prop({ type: [QuestionOptionSchema], default: [] })
  options: QuestionOption[];

  @Prop({ type: String, default: '', trim: true })
  answer: string;

  @Prop({ type: String, default: '', trim: true })
  explanation: string;

  @Prop({ type: [String], default: [] })
  tags: string[];

  @Prop({ type: String, default: null, trim: true })
  figureUrl?: string | null;

  @Prop({ type: String, default: null })
  figureSvg?: string | null;

  @Prop({ type: String, default: null })
  duplicateWarning: string | null;

  @Prop({ type: Number, default: null })
  sourcePage: number | null;

  @Prop({ type: String, default: '' })
  sourceExcerpt: string;

  @Prop({ type: AiDraftTranslationSchema, default: null })
  translated: AiDraftTranslation | null;

  @Prop({
    type: String,
    required: true,
    enum: AI_DRAFT_ITEM_STATUSES,
    default: 'pending',
  })
  status: AiDraftItemStatus;

  @Prop({ type: Types.ObjectId, ref: Question.name, default: null })
  savedQuestionId: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: Question.name, default: null })
  savedSecondaryQuestionId: Types.ObjectId | null;
}

export const AiGeneratedDraftItemSchema =
  SchemaFactory.createForClass(AiGeneratedDraftItem);

@Schema({ timestamps: true, collection: 'aigenerationbatches' })
export class AiGenerationBatch {
  @Prop({ type: Types.ObjectId, ref: Tenant.name, required: true, index: true })
  tenantId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: User.name, default: null })
  createdBy: Types.ObjectId | null;

  @Prop({ required: true, trim: true })
  title: string;

  @Prop({
    type: String,
    required: true,
    enum: AI_GENERATION_MODES,
    default: 'syllabus',
  })
  mode: AiGenerationMode;

  @Prop({
    type: String,
    required: true,
    enum: QUESTION_LANGUAGES,
    default: 'en',
  })
  language: QuestionLanguage;

  @Prop({ type: Boolean, required: true, default: false })
  includeBilingual: boolean;

  @Prop({ type: Types.ObjectId, ref: Chapter.name, required: true })
  chapterId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: Topic.name, default: null })
  topicId: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: Chapter.name, default: null })
  targetChapterId: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: Topic.name, default: null })
  targetTopicId: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: QuestionType.name, required: true })
  questionTypeId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: DifficultyLevel.name, required: true })
  difficultyLevelId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: BloomLevel.name, default: null })
  bloomLevelId: Types.ObjectId | null;

  @Prop({ type: Number, required: true, min: 5, max: 15 })
  count: number;

  @Prop({ type: String, default: '', trim: true })
  customPrompt: string;

  @Prop({ type: String, default: '', trim: true })
  contextText: string;

  @Prop({ type: Types.ObjectId, ref: Question.name, default: null })
  sourceQuestionId: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: Textbook.name, default: null })
  textbookId: Types.ObjectId | null;

  @Prop({ type: Number, default: null })
  ragChapterOrder: number | null;

  @Prop({ type: Number, default: null })
  ragPageStart: number | null;

  @Prop({ type: Number, default: null })
  ragPageEnd: number | null;

  @Prop({ type: String, default: '', trim: true })
  ragQuery: string;

  @Prop({ type: Boolean, required: true, default: false })
  includeDiagrams: boolean;

  @Prop({ type: String, default: null, trim: true })
  figureUrl?: string | null;

  @Prop({ type: [AiGeneratedDraftItemSchema], default: [] })
  items: AiGeneratedDraftItem[];

  @Prop({ type: String, default: 'free_llm_router' })
  provider: string;

  @Prop({ type: String, default: 'auto' })
  model: string;

  @Prop({ type: Number, default: 0 })
  durationMs: number;

  @Prop({ type: Date, default: null })
  deletedAt: Date | null;
}

export const AiGenerationBatchSchema =
  SchemaFactory.createForClass(AiGenerationBatch);

AiGenerationBatchSchema.index({ tenantId: 1, deletedAt: 1, createdAt: -1 });
AiGenerationBatchSchema.index({
  tenantId: 1,
  createdBy: 1,
  deletedAt: 1,
  createdAt: -1,
});
