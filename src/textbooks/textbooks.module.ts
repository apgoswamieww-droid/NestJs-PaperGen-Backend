import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Tenant, TenantSchema } from '../schemas/tenant.schema.js';
import {
  TextbookChunk,
  TextbookChunkSchema,
} from '../schemas/textbook-chunk.schema.js';
import { Textbook, TextbookSchema } from '../schemas/textbook.schema.js';
import { EmbeddingService } from './embedding.service.js';
import { PdfExtractorService } from './pdf-extractor.js';
import { TextbookRagService } from './textbook-rag.service.js';
import { TextbooksService } from './textbooks.service.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Textbook.name, schema: TextbookSchema },
      { name: TextbookChunk.name, schema: TextbookChunkSchema },
      { name: Tenant.name, schema: TenantSchema },
    ]),
  ],
  providers: [
    EmbeddingService,
    PdfExtractorService,
    TextbookRagService,
    TextbooksService,
  ],
  exports: [
    EmbeddingService,
    PdfExtractorService,
    TextbookRagService,
    TextbooksService,
  ],
})
export class TextbooksCoreModule {}
