import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, type HydratedDocument } from 'mongoose';
import { BloomLevel } from './bloom-level.schema.js';
import { DifficultyLevel } from './difficulty-level.schema.js';
import { QUESTION_STATUSES, type QuestionStatus } from './question.schema.js';
import { Tenant } from './tenant.schema.js';
import { User } from './user.schema.js';

export type AutoMcqConfigDocument = HydratedDocument<AutoMcqConfig>;

@Schema({ _id: false })
export class DifficultyWeightItem {
  @Prop({ type: Types.ObjectId, ref: DifficultyLevel.name, required: true })
  difficultyLevelId: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 0, max: 100 })
  weight: number;
}

export const DifficultyWeightItemSchema =
  SchemaFactory.createForClass(DifficultyWeightItem);

@Schema({ _id: false })
export class BloomWeightItem {
  @Prop({ type: Types.ObjectId, ref: BloomLevel.name, required: true })
  bloomLevelId: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 0, max: 100 })
  weight: number;
}

export const BloomWeightItemSchema =
  SchemaFactory.createForClass(BloomWeightItem);

@Schema({ timestamps: true, collection: 'auto_mcq_configs' })
export class AutoMcqConfig {
  @Prop({
    type: Types.ObjectId,
    ref: Tenant.name,
    required: true,
    unique: true,
    index: true,
  })
  tenantId: Types.ObjectId;

  @Prop({ type: Boolean, required: true, default: false, index: true })
  enabled: boolean;

  @Prop({ type: Number, required: true, default: 10, min: 1, max: 25 })
  questionsPerRun: number;

  @Prop({ type: Number, required: true, default: 60, min: 15, max: 1440 })
  intervalMinutes: number;

  @Prop({ type: Number, required: true, default: 120, min: 1, max: 500 })
  dailyCap: number;

  @Prop({
    type: String,
    required: true,
    enum: QUESTION_STATUSES,
    default: 'inactive',
  })
  defaultStatus: QuestionStatus;

  @Prop({ type: [Types.ObjectId], default: [] })
  mediumIds: Types.ObjectId[];

  @Prop({ type: [Types.ObjectId], default: [] })
  standardIds: Types.ObjectId[];

  @Prop({ type: [Types.ObjectId], default: [] })
  subjectIds: Types.ObjectId[];

  @Prop({ type: [DifficultyWeightItemSchema], default: [] })
  difficultyWeights: DifficultyWeightItem[];

  @Prop({ type: [BloomWeightItemSchema], default: [] })
  bloomWeights: BloomWeightItem[];

  @Prop({ type: String, default: '', trim: true, maxlength: 500 })
  customInstructions: string;

  @Prop({ type: Date, default: null })
  lastRunAt: Date | null;

  @Prop({ type: Date, default: null })
  lastSuccessAt: Date | null;

  @Prop({ type: Date, default: null })
  lockUntil: Date | null;

  @Prop({ type: Number, required: true, default: 0 })
  cursorIndex: number;

  @Prop({ type: Types.ObjectId, ref: User.name, default: null })
  updatedBy: Types.ObjectId | null;
}

export const AutoMcqConfigSchema = SchemaFactory.createForClass(AutoMcqConfig);
