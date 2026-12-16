import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, type HydratedDocument } from 'mongoose';
import { Tenant } from './tenant.schema.js';

export const AUTO_MCQ_TRIGGERS = ['startup', 'hourly_cron', 'manual'] as const;
export const AUTO_MCQ_RUN_STATUSES = [
  'completed',
  'partial',
  'skipped_ai_offline',
  'skipped_no_materials',
  'skipped_daily_cap',
  'failed',
] as const;

export type AutoMcqTrigger = (typeof AUTO_MCQ_TRIGGERS)[number];
export type AutoMcqRunStatus = (typeof AUTO_MCQ_RUN_STATUSES)[number];
export type AutoMcqRunLogDocument = HydratedDocument<AutoMcqRunLog>;

@Schema({ _id: false })
export class AutoMcqRunBreakdownItem {
  @Prop({ required: true })
  textbookId: string;

  @Prop({ required: true })
  textbookTitle: string;

  @Prop({ required: true })
  mediumName: string;

  @Prop({ required: true })
  standardName: string;

  @Prop({ required: true })
  subjectName: string;

  @Prop({ required: true })
  chapterId: string;

  @Prop({ required: true })
  chapterName: string;

  @Prop({ type: String, default: null })
  topicId: string | null;

  @Prop({ type: String, default: null })
  topicName: string | null;

  @Prop({ required: true })
  difficultyName: string;

  @Prop({ type: String, default: null })
  bloomName: string | null;

  @Prop({ type: Number, required: true, default: 0 })
  requested: number;

  @Prop({ type: Number, required: true, default: 0 })
  saved: number;

  @Prop({ type: Number, required: true, default: 0 })
  skippedDuplicates: number;

  @Prop({ type: [String], default: [] })
  savedQuestionIds: string[];

  @Prop({ type: String, default: '' })
  error: string;
}

export const AutoMcqRunBreakdownItemSchema = SchemaFactory.createForClass(
  AutoMcqRunBreakdownItem,
);

@Schema({ timestamps: true, collection: 'auto_mcq_run_logs' })
export class AutoMcqRunLog {
  @Prop({ type: Types.ObjectId, ref: Tenant.name, required: true, index: true })
  tenantId: Types.ObjectId;

  @Prop({ type: Date, required: true, index: true })
  startedAt: Date;

  @Prop({ type: Date, required: true })
  finishedAt: Date;

  @Prop({ type: String, required: true, enum: AUTO_MCQ_TRIGGERS })
  trigger: AutoMcqTrigger;

  @Prop({ type: String, required: true, enum: AUTO_MCQ_RUN_STATUSES })
  status: AutoMcqRunStatus;

  @Prop({ type: String, default: '' })
  aiProvider: string;

  @Prop({ type: String, default: '' })
  aiModel: string;

  @Prop({ type: Number, required: true, default: 0 })
  requestedCount: number;

  @Prop({ type: Number, required: true, default: 0 })
  generatedCount: number;

  @Prop({ type: Number, required: true, default: 0 })
  duplicateSkippedCount: number;

  @Prop({ type: Number, required: true, default: 0 })
  savedCount: number;

  @Prop({ type: [AutoMcqRunBreakdownItemSchema], default: [] })
  itemsBreakdown: AutoMcqRunBreakdownItem[];

  @Prop({ type: String, default: '' })
  errorMessage: string;
}

export const AutoMcqRunLogSchema = SchemaFactory.createForClass(AutoMcqRunLog);
AutoMcqRunLogSchema.index({ tenantId: 1, startedAt: -1 });
