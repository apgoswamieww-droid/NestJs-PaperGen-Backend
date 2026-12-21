import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, type HydratedDocument } from 'mongoose';
import {
  BLUEPRINT_CHOICE_MODES,
  BLUEPRINT_EXAM_CATEGORIES,
  BLUEPRINT_EXAM_TRACKS,
  BLUEPRINT_LANGUAGE_MODES,
  type BlueprintChoiceMode,
  type BlueprintExamCategory,
  type BlueprintExamTrack,
  type BlueprintLanguageMode,
  Blueprint,
} from './blueprint.schema.js';
import { ExamType } from './exam-type.schema.js';
import { Medium } from './medium.schema.js';
import {
  QUESTION_LANGUAGES,
  type QuestionLanguage,
} from './question.schema.js';
import { Standard } from './standard.schema.js';
import { Subject } from './subject.schema.js';
import { Tenant } from './tenant.schema.js';
import { User } from './user.schema.js';

export const PAPER_STATUSES = ['draft', 'finalized'] as const;
export const PAPER_LAYOUTS = ['single_column', 'two_column'] as const;
export const BILINGUAL_LAYOUTS = ['stacked', 'side_by_side'] as const;
export const OPTION_LAYOUTS = [
  'auto',
  'one_column',
  'two_column',
  'inline',
  'custom',
] as const;

export type PaperStatus = (typeof PAPER_STATUSES)[number];
export type PaperLayout = (typeof PAPER_LAYOUTS)[number];
export type BilingualLayout = (typeof BILINGUAL_LAYOUTS)[number];
export type OptionLayout = (typeof OPTION_LAYOUTS)[number];

export type GeneratedPaperDocument = HydratedDocument<GeneratedPaper>;

@Schema({ _id: false })
export class PaperOptionSnapshot {
  @Prop({ required: true, trim: true })
  key: string;

  @Prop({ type: String, default: '', trim: true })
  text: string;

  @Prop({ type: Boolean, required: true, default: false })
  isCorrect: boolean;

  @Prop({ type: String, default: null, trim: true })
  figureUrl?: string | null;

  @Prop({ type: String, default: null })
  figureSvg?: string | null;
}

export const PaperOptionSnapshotSchema =
  SchemaFactory.createForClass(PaperOptionSnapshot);

@Schema({ _id: false })
export class PaperSecondaryQuestionSnapshot {
  @Prop({ type: Types.ObjectId, required: true })
  questionId: Types.ObjectId;

  @Prop({ type: String, required: true, enum: QUESTION_LANGUAGES })
  language: QuestionLanguage;

  @Prop({ required: true, trim: true })
  text: string;

  @Prop({ type: [PaperOptionSnapshotSchema], default: [] })
  options: PaperOptionSnapshot[];

  @Prop({ type: String, default: '', trim: true })
  answer: string;

  @Prop({ type: String, default: '', trim: true })
  explanation: string;

  @Prop({ type: String, default: null, trim: true })
  figureUrl?: string | null;

  @Prop({ type: String, default: null })
  figureSvg?: string | null;
}

export const PaperSecondaryQuestionSnapshotSchema =
  SchemaFactory.createForClass(PaperSecondaryQuestionSnapshot);

@Schema({ _id: false })
export class PaperOrAlternativeSnapshot {
  @Prop({ type: Types.ObjectId, required: true })
  questionId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, default: null })
  secondaryQuestionId: Types.ObjectId | null;

  @Prop({ type: String, default: '', trim: true })
  chapterName: string;

  @Prop({ type: String, required: true, enum: QUESTION_LANGUAGES })
  language: QuestionLanguage;

  @Prop({ required: true, trim: true })
  text: string;

  @Prop({ type: [PaperOptionSnapshotSchema], default: [] })
  options: PaperOptionSnapshot[];

  @Prop({ type: String, default: '', trim: true })
  answer: string;

  @Prop({ type: String, default: '', trim: true })
  explanation: string;

  @Prop({ type: String, default: null, trim: true })
  figureUrl?: string | null;

  @Prop({ type: String, default: null })
  figureSvg?: string | null;

  @Prop({
    type: PaperSecondaryQuestionSnapshotSchema,
    default: null,
  })
  secondary: PaperSecondaryQuestionSnapshot | null;
}

export const PaperOrAlternativeSnapshotSchema = SchemaFactory.createForClass(
  PaperOrAlternativeSnapshot,
);

@Schema({ _id: false })
export class PaperOptionsCustomLayout {
  @Prop({ type: Number, required: true, min: 1, max: 4, default: 3 })
  columns: number;

  @Prop({ type: Number, required: true, min: 0, max: 48, default: 12 })
  columnGap: number;

  @Prop({ type: Number, required: true, min: 0, max: 32, default: 4 })
  rowGap: number;
}

export const PaperOptionsCustomLayoutSchema = SchemaFactory.createForClass(
  PaperOptionsCustomLayout,
);

@Schema({ _id: false })
export class PaperQuestionItem {
  @Prop({ required: true, trim: true })
  slotId: string;

  @Prop({ required: true, min: 1, max: 1000 })
  questionNumber: number;

  @Prop({ required: true, trim: true })
  ruleId: string;

  @Prop({ type: Types.ObjectId, required: true })
  questionId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, default: null })
  secondaryQuestionId: Types.ObjectId | null;

  @Prop({ required: true, trim: true })
  questionTypeName: string;

  @Prop({ type: String, default: '', trim: true })
  chapterName: string;

  @Prop({ type: String, default: '', trim: true })
  difficultyName: string;

  @Prop({ type: String, default: '', trim: true })
  bloomName: string;

  @Prop({ required: true, min: 0.25, max: 100 })
  marks: number;

  @Prop({ type: Number, required: true, min: 0, max: 25, default: 0 })
  negativeMarks: number;

  @Prop({ type: Boolean, required: true, default: false })
  partialMarking: boolean;

  @Prop({ type: String, required: true, enum: QUESTION_LANGUAGES })
  language: QuestionLanguage;

  @Prop({ required: true, trim: true })
  text: string;

  @Prop({ type: [PaperOptionSnapshotSchema], default: [] })
  options: PaperOptionSnapshot[];

  @Prop({ type: String, default: '', trim: true })
  answer: string;

  @Prop({ type: String, default: '', trim: true })
  explanation: string;

  @Prop({ type: String, default: null, trim: true })
  figureUrl?: string | null;

  @Prop({ type: String, default: null })
  figureSvg?: string | null;

  @Prop({
    type: PaperSecondaryQuestionSnapshotSchema,
    default: null,
  })
  secondary: PaperSecondaryQuestionSnapshot | null;

  @Prop({
    type: PaperOrAlternativeSnapshotSchema,
    default: null,
  })
  orAlternative: PaperOrAlternativeSnapshot | null;

  @Prop({
    type: String,
    enum: OPTION_LAYOUTS,
    default: 'auto',
  })
  optionsLayout?: OptionLayout;

  @Prop({
    type: PaperOptionsCustomLayoutSchema,
    default: null,
  })
  optionsCustomLayout?: PaperOptionsCustomLayout | null;
}

export const PaperQuestionItemSchema =
  SchemaFactory.createForClass(PaperQuestionItem);

@Schema({ _id: false })
export class PaperSectionSnapshot {
  @Prop({ required: true, trim: true })
  sectionKey: string;

  @Prop({ required: true, trim: true })
  title: string;

  @Prop({ type: String, default: '', trim: true })
  instructions: string;

  @Prop({ required: true, min: 1, max: 50 })
  order: number;

  @Prop({ type: String, default: '', trim: true })
  subjectName: string;

  @Prop({
    type: String,
    required: true,
    enum: BLUEPRINT_CHOICE_MODES,
    default: 'all_compulsory',
  })
  choiceMode: BlueprintChoiceMode;

  @Prop({ type: [PaperQuestionItemSchema], default: [] })
  items: PaperQuestionItem[];
}

export const PaperSectionSnapshotSchema =
  SchemaFactory.createForClass(PaperSectionSnapshot);

@Schema({ _id: false })
export class PaperSetVariant {
  @Prop({ required: true, trim: true })
  setCode: string;

  @Prop({ type: [String], default: [] })
  slotOrder: string[];

  @Prop({ type: Object, default: {} })
  optionOrders: Record<string, string[]>;
}

export const PaperSetVariantSchema =
  SchemaFactory.createForClass(PaperSetVariant);

@Schema({ _id: false })
export class PaperHeaderConfig {
  @Prop({ type: String, default: '', trim: true })
  schoolName: string;

  @Prop({ type: String, default: '', trim: true })
  subtitle: string;

  @Prop({ type: Boolean, default: true })
  showLogo: boolean;

  @Prop({ type: String, default: '', trim: true })
  watermarkText: string;

  @Prop({ type: Boolean, default: true })
  showExamDate: boolean;

  @Prop({ type: Boolean, default: true })
  showStudentMetaBox: boolean;
}

export const PaperHeaderConfigSchema =
  SchemaFactory.createForClass(PaperHeaderConfig);

@Schema({ timestamps: true, collection: 'papers' })
export class GeneratedPaper {
  @Prop({ type: Types.ObjectId, ref: Tenant.name, required: true, index: true })
  tenantId: Types.ObjectId;

  @Prop({
    type: Types.ObjectId,
    ref: Blueprint.name,
    required: true,
    index: true,
  })
  blueprintId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  title: string;

  @Prop({ required: true, trim: true })
  paperCode: string;

  @Prop({ type: Date, default: null })
  examDate: Date | null;

  @Prop({ type: String, default: '', trim: true })
  batchOrShift: string;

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

  @Prop({ type: Types.ObjectId, ref: ExamType.name, required: true })
  examTypeId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  examTypeName: string;

  @Prop({ type: Types.ObjectId, ref: Medium.name, required: true })
  mediumId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  mediumName: string;

  @Prop({ type: Types.ObjectId, ref: Standard.name, required: true })
  standardId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  standardName: string;

  @Prop({ type: Types.ObjectId, ref: Subject.name, required: true })
  subjectId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  subjectName: string;

  @Prop({
    type: String,
    required: true,
    enum: BLUEPRINT_LANGUAGE_MODES,
    default: 'single',
  })
  languageMode: BlueprintLanguageMode;

  @Prop({
    type: String,
    required: true,
    enum: BILINGUAL_LAYOUTS,
    default: 'stacked',
  })
  bilingualLayout: BilingualLayout;

  @Prop({
    type: String,
    required: true,
    enum: PAPER_LAYOUTS,
    default: 'two_column',
  })
  paperLayout: PaperLayout;

  @Prop({ required: true, min: 1, max: 2000 })
  totalMarks: number;

  @Prop({ type: Number, default: null, min: 1, max: 2000 })
  passingMarks: number | null;

  @Prop({ required: true, min: 5, max: 600 })
  durationMinutes: number;

  @Prop({ type: PaperHeaderConfigSchema, default: () => ({}) })
  headerConfig: PaperHeaderConfig;

  @Prop({ type: [String], default: [] })
  instructions: string[];

  @Prop({ type: [PaperSectionSnapshotSchema], default: [] })
  sections: PaperSectionSnapshot[];

  @Prop({ type: [PaperSetVariantSchema], default: [] })
  sets: PaperSetVariant[];

  @Prop({ type: [String], default: [] })
  assemblyWarnings: string[];

  @Prop({
    type: String,
    required: true,
    enum: PAPER_STATUSES,
    default: 'draft',
    index: true,
  })
  status: PaperStatus;

  @Prop({ type: Date, default: null })
  finalizedAt: Date | null;

  @Prop({ type: Types.ObjectId, ref: User.name, default: null })
  createdBy: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: User.name, default: null })
  updatedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  deletedAt: Date | null;
}

export const GeneratedPaperSchema =
  SchemaFactory.createForClass(GeneratedPaper);

GeneratedPaperSchema.index({
  tenantId: 1,
  deletedAt: 1,
  status: 1,
  createdAt: -1,
});
GeneratedPaperSchema.index({
  tenantId: 1,
  blueprintId: 1,
  deletedAt: 1,
});
