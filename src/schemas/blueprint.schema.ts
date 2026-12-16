import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, type HydratedDocument } from 'mongoose';
import { BloomLevel } from './bloom-level.schema.js';
import { Chapter } from './chapter.schema.js';
import { DifficultyLevel } from './difficulty-level.schema.js';
import { ExamType } from './exam-type.schema.js';
import { Medium } from './medium.schema.js';
import { QuestionType } from './question-type.schema.js';
import { Standard } from './standard.schema.js';
import { Subject } from './subject.schema.js';
import { Tenant } from './tenant.schema.js';
import { Topic } from './topic.schema.js';
import { User } from './user.schema.js';

export const BLUEPRINT_STATUSES = ['draft', 'active', 'inactive'] as const;
export const BLUEPRINT_LANGUAGE_MODES = ['single', 'bilingual'] as const;
export const BLUEPRINT_EXAM_CATEGORIES = ['competitive', 'board'] as const;
export const BLUEPRINT_EXAM_TRACKS = [
  'jee_main',
  'jee_advanced',
  'neet',
  'gujcet',
  'gseb',
  'cbse',
  'icse',
  'ncert',
  'custom',
] as const;
export const BLUEPRINT_CHOICE_MODES = [
  'all_compulsory',
  'attempt_any_n',
  'internal_or_pairs',
] as const;

export type BlueprintStatus = (typeof BLUEPRINT_STATUSES)[number];
export type BlueprintLanguageMode = (typeof BLUEPRINT_LANGUAGE_MODES)[number];
export type BlueprintExamCategory = (typeof BLUEPRINT_EXAM_CATEGORIES)[number];
export type BlueprintExamTrack = (typeof BLUEPRINT_EXAM_TRACKS)[number];
export type BlueprintChoiceMode = (typeof BLUEPRINT_CHOICE_MODES)[number];

export type BlueprintDocument = HydratedDocument<Blueprint>;

@Schema({ _id: false })
export class BlueprintRule {
  @Prop({ required: true, trim: true })
  ruleId: string;

  @Prop({ required: true, min: 1, max: 200 })
  order: number;

  @Prop({
    type: Types.ObjectId,
    ref: QuestionType.name,
    required: true,
  })
  questionTypeId: Types.ObjectId;

  @Prop({ required: true, min: 1, max: 200 })
  questionCount: number;

  @Prop({ required: true, min: 1, max: 200 })
  attemptCount: number;

  @Prop({ required: true, min: 0.25, max: 100 })
  marksPerQuestion: number;

  @Prop({ type: Number, required: true, min: 0, max: 25, default: 0 })
  negativeMarksPerQuestion: number;

  @Prop({ type: Boolean, required: true, default: false })
  partialMarking: boolean;

  @Prop({ type: Boolean, required: true, default: false })
  hasInternalOr: boolean;

  @Prop({
    type: [Types.ObjectId],
    ref: Chapter.name,
    default: [],
  })
  chapterIds: Types.ObjectId[];

  @Prop({
    type: [Types.ObjectId],
    ref: Topic.name,
    default: [],
  })
  topicIds: Types.ObjectId[];

  @Prop({
    type: Types.ObjectId,
    ref: DifficultyLevel.name,
    default: null,
  })
  difficultyLevelId: Types.ObjectId | null;

  @Prop({
    type: Types.ObjectId,
    ref: BloomLevel.name,
    default: null,
  })
  bloomLevelId: Types.ObjectId | null;

  @Prop({ type: Boolean, required: true, default: false })
  requireBilingualPair: boolean;

  @Prop({ type: String, default: '', trim: true })
  notes: string;
}

export const BlueprintRuleSchema = SchemaFactory.createForClass(BlueprintRule);

@Schema({ _id: false })
export class BlueprintSection {
  @Prop({ required: true, trim: true })
  sectionKey: string;

  @Prop({ required: true, trim: true })
  title: string;

  @Prop({ type: String, default: '', trim: true })
  instructions: string;

  @Prop({ required: true, min: 1, max: 50 })
  order: number;

  @Prop({
    type: Types.ObjectId,
    ref: Subject.name,
    default: null,
  })
  subjectId: Types.ObjectId | null;

  @Prop({
    type: String,
    required: true,
    enum: BLUEPRINT_CHOICE_MODES,
    default: 'all_compulsory',
  })
  choiceMode: BlueprintChoiceMode;

  @Prop({ type: [BlueprintRuleSchema], default: [] })
  rules: BlueprintRule[];
}

export const BlueprintSectionSchema =
  SchemaFactory.createForClass(BlueprintSection);

@Schema({ _id: false })
export class BlueprintTargetSlice {
  @Prop({ required: true, trim: true })
  label: string;

  @Prop({ required: true, min: 0, max: 100 })
  targetPercent: number;
}

export const BlueprintTargetSliceSchema =
  SchemaFactory.createForClass(BlueprintTargetSlice);

@Schema({ _id: false })
export class BlueprintTargets {
  @Prop({ type: [BlueprintTargetSliceSchema], default: [] })
  difficulty: BlueprintTargetSlice[];

  @Prop({ type: [BlueprintTargetSliceSchema], default: [] })
  bloom: BlueprintTargetSlice[];
}

export const BlueprintTargetsSchema =
  SchemaFactory.createForClass(BlueprintTargets);

@Schema({ timestamps: true, collection: 'blueprints' })
export class Blueprint {
  @Prop({ type: Types.ObjectId, ref: Tenant.name, required: true, index: true })
  tenantId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ type: String, required: true, lowercase: true, trim: true })
  nameKey: string;

  @Prop({ type: String, default: '', trim: true })
  code: string;

  @Prop({ type: String, default: '', trim: true })
  description: string;

  @Prop({
    type: String,
    required: true,
    enum: BLUEPRINT_EXAM_CATEGORIES,
    default: 'competitive',
    index: true,
  })
  examCategory: BlueprintExamCategory;

  @Prop({
    type: String,
    required: true,
    enum: BLUEPRINT_EXAM_TRACKS,
    default: 'jee_main',
    index: true,
  })
  examBoardOrTrack: BlueprintExamTrack;

  @Prop({
    type: Types.ObjectId,
    ref: ExamType.name,
    required: true,
    index: true,
  })
  examTypeId: Types.ObjectId;

  @Prop({
    type: Types.ObjectId,
    ref: Medium.name,
    required: true,
    index: true,
  })
  mediumId: Types.ObjectId;

  @Prop({
    type: Types.ObjectId,
    ref: Standard.name,
    required: true,
    index: true,
  })
  standardId: Types.ObjectId;

  @Prop({
    type: Types.ObjectId,
    ref: Subject.name,
    required: true,
    index: true,
  })
  subjectId: Types.ObjectId;

  @Prop({ type: Boolean, required: true, default: false })
  multiSubject: boolean;

  @Prop({
    type: String,
    required: true,
    enum: BLUEPRINT_LANGUAGE_MODES,
    default: 'single',
  })
  languageMode: BlueprintLanguageMode;

  @Prop({ required: true, min: 1, max: 2000 })
  totalMarks: number;

  @Prop({ type: Number, default: null, min: 1, max: 2000 })
  passingMarks: number | null;

  @Prop({ required: true, min: 5, max: 600 })
  durationMinutes: number;

  @Prop({ type: [String], default: [] })
  instructions: string[];

  @Prop({ type: [BlueprintSectionSchema], default: [] })
  sections: BlueprintSection[];

  @Prop({
    type: BlueprintTargetsSchema,
    default: () => ({ difficulty: [], bloom: [] }),
  })
  targets: BlueprintTargets;

  @Prop({
    type: String,
    required: true,
    enum: BLUEPRINT_STATUSES,
    default: 'draft',
    index: true,
  })
  status: BlueprintStatus;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  usageCount: number;

  @Prop({ type: Types.ObjectId, ref: User.name, default: null })
  createdBy: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: User.name, default: null })
  updatedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  deletedAt: Date | null;
}

export const BlueprintSchema = SchemaFactory.createForClass(Blueprint);

BlueprintSchema.index({
  tenantId: 1,
  deletedAt: 1,
  status: 1,
  updatedAt: -1,
});
BlueprintSchema.index({
  tenantId: 1,
  subjectId: 1,
  examTypeId: 1,
  deletedAt: 1,
});
BlueprintSchema.index({
  tenantId: 1,
  mediumId: 1,
  standardId: 1,
  deletedAt: 1,
});
BlueprintSchema.index({
  tenantId: 1,
  examCategory: 1,
  examBoardOrTrack: 1,
  deletedAt: 1,
});
