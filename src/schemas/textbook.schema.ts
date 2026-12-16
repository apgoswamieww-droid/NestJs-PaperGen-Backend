import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, type HydratedDocument } from 'mongoose';
import { Tenant } from './tenant.schema.js';
import { PlatformAdmin } from './platform-admin.schema.js';
import { User } from './user.schema.js';

export const TEXTBOOK_SCOPES = ['platform', 'school'] as const;
export const TEXTBOOK_BOARDS = [
  'ncert',
  'gseb',
  'cbse',
  'icse',
  'state',
  'other',
] as const;
export const TEXTBOOK_LANGUAGES = ['en', 'gu'] as const;
export const TEXTBOOK_MATERIAL_TYPES = [
  'textbook',
  'reference',
  'notes',
] as const;
export const TEXTBOOK_INGESTION_STATUSES = [
  'queued',
  'extracting',
  'ocr_processing',
  'embedding',
  'ready',
  'failed',
] as const;

export type TextbookScope = (typeof TEXTBOOK_SCOPES)[number];
export type TextbookBoard = (typeof TEXTBOOK_BOARDS)[number];
export type TextbookLanguage = (typeof TEXTBOOK_LANGUAGES)[number];
export type TextbookMaterialType = (typeof TEXTBOOK_MATERIAL_TYPES)[number];
export type TextbookIngestionStatus =
  (typeof TEXTBOOK_INGESTION_STATUSES)[number];
export type TextbookDocument = HydratedDocument<Textbook>;

@Schema({ _id: false })
export class TextbookChapterRange {
  @Prop({ required: true, min: 1, max: 200 })
  chapterOrder: number;

  @Prop({ required: true, trim: true })
  title: string;

  @Prop({ type: String, default: null, trim: true })
  equivalenceKey: string | null;

  @Prop({ required: true, min: 1 })
  startPage: number;

  @Prop({ required: true, min: 1 })
  endPage: number;

  @Prop({ type: Number, default: 0 })
  chunkCount: number;
}

export const TextbookChapterRangeSchema =
  SchemaFactory.createForClass(TextbookChapterRange);

@Schema({ timestamps: true, collection: 'textbooks' })
export class Textbook {
  @Prop({
    type: String,
    required: true,
    enum: TEXTBOOK_SCOPES,
    default: 'platform',
    index: true,
  })
  scope: TextbookScope;

  @Prop({ type: Types.ObjectId, ref: Tenant.name, default: null, index: true })
  tenantId: Types.ObjectId | null;

  @Prop({ required: true, trim: true })
  title: string;

  @Prop({
    type: String,
    required: true,
    enum: TEXTBOOK_BOARDS,
    default: 'ncert',
  })
  board: TextbookBoard;

  @Prop({
    type: String,
    required: true,
    enum: TEXTBOOK_LANGUAGES,
    default: 'en',
  })
  language: TextbookLanguage;

  @Prop({
    type: String,
    required: true,
    enum: TEXTBOOK_MATERIAL_TYPES,
    default: 'textbook',
  })
  materialType: TextbookMaterialType;

  @Prop({ required: true, min: 1, max: 12 })
  standardOrder: number;

  @Prop({ required: true, trim: true })
  subjectName: string;

  @Prop({ type: String, default: '', lowercase: true, trim: true })
  subjectKey: string;

  @Prop({ type: String, default: '', trim: true })
  editionYear: string;

  @Prop({ required: true, trim: true })
  fileName: string;

  @Prop({ type: String, default: 'application/pdf' })
  mimeType: string;

  @Prop({ required: true, min: 1 })
  fileSizeBytes: number;

  @Prop({ required: true, trim: true, index: true })
  fileHash: string;

  @Prop({ required: true, enum: ['local', 's3'], default: 'local' })
  storageDriver: 'local' | 's3';

  @Prop({ type: String, default: '' })
  storageBucket: string;

  @Prop({ required: true, trim: true })
  storageKey: string;

  @Prop({ type: Number, default: 0 })
  totalPages: number;

  @Prop({ type: Number, default: 0 })
  processedPages: number;

  @Prop({ type: Number, default: 0 })
  ocrPagesCount: number;

  @Prop({ type: Number, default: 0 })
  chunkCount: number;

  @Prop({
    type: String,
    required: true,
    enum: TEXTBOOK_INGESTION_STATUSES,
    default: 'queued',
    index: true,
  })
  ingestionStatus: TextbookIngestionStatus;

  @Prop({ type: Number, default: 0, min: 0, max: 100 })
  ingestionProgress: number;

  @Prop({ type: String, default: '' })
  errorMessage: string;

  @Prop({ type: [TextbookChapterRangeSchema], default: [] })
  chaptersMap: TextbookChapterRange[];

  @Prop({ type: Types.ObjectId, ref: PlatformAdmin.name, default: null })
  uploadedByAdminId: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: User.name, default: null })
  uploadedByUserId: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  deletedAt: Date | null;
}

export const TextbookSchema = SchemaFactory.createForClass(Textbook);

TextbookSchema.index({
  scope: 1,
  deletedAt: 1,
  standardOrder: 1,
  language: 1,
});
TextbookSchema.index({ tenantId: 1, deletedAt: 1, standardOrder: 1 });
TextbookSchema.index({ fileHash: 1, scope: 1, tenantId: 1, deletedAt: 1 });
