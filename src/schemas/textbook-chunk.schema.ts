import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, type HydratedDocument } from 'mongoose';
import { Tenant } from './tenant.schema.js';
import {
  TEXTBOOK_SCOPES,
  Textbook,
  type TextbookScope,
} from './textbook.schema.js';

export type TextbookChunkDocument = HydratedDocument<TextbookChunk>;

@Schema({ timestamps: false, collection: 'textbookchunks' })
export class TextbookChunk {
  @Prop({
    type: Types.ObjectId,
    ref: Textbook.name,
    required: true,
    index: true,
  })
  textbookId: Types.ObjectId;

  @Prop({
    type: String,
    required: true,
    enum: TEXTBOOK_SCOPES,
    default: 'platform',
  })
  scope: TextbookScope;

  @Prop({ type: Types.ObjectId, ref: Tenant.name, default: null })
  tenantId: Types.ObjectId | null;

  @Prop({ type: Number, default: null })
  chapterOrder: number | null;

  @Prop({ type: String, default: null, trim: true })
  equivalenceKey: string | null;

  @Prop({ required: true, min: 1 })
  pageNumber: number;

  @Prop({ required: true, min: 0 })
  chunkIndex: number;

  @Prop({ type: String, default: '', trim: true })
  heading: string;

  @Prop({ required: true })
  content: string;

  @Prop({ type: Number, default: 0 })
  tokenEstimate: number;

  @Prop({ type: [String], default: [] })
  keywords: string[];

  @Prop({ type: Buffer, default: null })
  embeddingBuffer: Buffer | null;

  @Prop({ type: Number, default: 0 })
  embeddingScale: number;

  @Prop({ type: Number, default: 0 })
  embeddingDim: number;
}

export const TextbookChunkSchema = SchemaFactory.createForClass(TextbookChunk);

TextbookChunkSchema.index({ textbookId: 1, chapterOrder: 1, pageNumber: 1 });
TextbookChunkSchema.index({ textbookId: 1, chunkIndex: 1 });
TextbookChunkSchema.index({ tenantId: 1, textbookId: 1 });
