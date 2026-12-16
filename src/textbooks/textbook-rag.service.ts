import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model, type QueryFilter } from 'mongoose';
import {
  TextbookChunk,
  type TextbookChunkDocument,
} from '../schemas/textbook-chunk.schema.js';
import { Textbook } from '../schemas/textbook.schema.js';
import { EmbeddingService } from './embedding.service.js';
import { cosineSimilarityWithInt8 } from './quantization.js';
import type {
  RetrieveTextbookContextInput,
  RetrievedTextbookChunk,
} from './textbooks.types.js';

@Injectable()
export class TextbookRagService {
  constructor(
    @InjectModel(Textbook.name)
    private readonly textbookModel: Model<Textbook>,
    @InjectModel(TextbookChunk.name)
    private readonly chunkModel: Model<TextbookChunk>,
    private readonly embeddingService: EmbeddingService,
  ) {}

  async retrieveContext(
    input: RetrieveTextbookContextInput,
  ): Promise<RetrievedTextbookChunk[]> {
    if (!Types.ObjectId.isValid(input.textbookId)) {
      throw new NotFoundException('Selected textbook was not found.');
    }

    const bookId = new Types.ObjectId(input.textbookId);
    const tenantObjectId =
      input.tenantId && Types.ObjectId.isValid(input.tenantId)
        ? new Types.ObjectId(input.tenantId)
        : null;

    const bookFilter: QueryFilter<Textbook> = {
      _id: bookId,
      deletedAt: null,
      $or: [
        { scope: 'platform' },
        ...(tenantObjectId
          ? [{ scope: 'school' as const, tenantId: tenantObjectId }]
          : []),
      ],
    };

    const book = await this.textbookModel.findOne(bookFilter).exec();

    if (!book) {
      throw new NotFoundException('Selected textbook is not accessible.');
    }

    if (book.ingestionStatus !== 'ready' || book.chunkCount === 0) {
      throw new BadRequestException(
        'Selected textbook is still processing or has no indexed text yet.',
      );
    }

    const filter: QueryFilter<TextbookChunk> = { textbookId: book._id };

    if (input.chapterOrder !== undefined && input.chapterOrder !== null) {
      filter.chapterOrder = input.chapterOrder;
    }

    if (
      (input.pageStart !== undefined && input.pageStart !== null) ||
      (input.pageEnd !== undefined && input.pageEnd !== null)
    ) {
      filter.pageNumber = {
        ...(input.pageStart ? { $gte: input.pageStart } : {}),
        ...(input.pageEnd ? { $lte: input.pageEnd } : {}),
      };
    }

    let chunks = await this.chunkModel.find(filter).limit(500).exec();

    if (chunks.length === 0 && input.chapterOrder !== undefined) {
      chunks = await this.chunkModel
        .find({ textbookId: book._id })
        .limit(500)
        .exec();
    }

    if (chunks.length === 0) {
      return [];
    }

    const topK = Math.min(Math.max(input.topK ?? 6, 1), 12);
    const queryText = input.queryText.trim();
    const queryTokens = tokenizeForSearch(queryText);
    const embeddedQuery =
      queryText !== ''
        ? await this.embeddingService.embedText(queryText)
        : null;

    const scored = chunks.map((chunk) => {
      const lexical = scoreLexicalMatch(queryTokens, chunk);
      const vectorScore =
        embeddedQuery &&
        chunk.embeddingBuffer &&
        chunk.embeddingDim === embeddedQuery.dim &&
        chunk.embeddingScale > 0
          ? cosineSimilarityWithInt8(
              embeddedQuery.vector,
              chunk.embeddingBuffer,
              chunk.embeddingScale,
            )
          : 0;

      const combined =
        queryTokens.length > 0
          ? 0.55 * Math.max(0, vectorScore) + 0.45 * lexical
          : 1 / (1 + chunk.chunkIndex * 0.05);

      return {
        chunk,
        score: combined,
      };
    });

    scored.sort(
      (a, b) => b.score - a.score || a.chunk.pageNumber - b.chunk.pageNumber,
    );

    const selected: RetrievedTextbookChunk[] = [];
    let totalChars = 0;

    for (const entry of scored) {
      if (selected.length >= topK) {
        break;
      }

      if (
        totalChars + entry.chunk.content.length > 11_000 &&
        selected.length > 0
      ) {
        break;
      }

      totalChars += entry.chunk.content.length;
      selected.push({
        chunkId: entry.chunk._id.toString(),
        textbookId: book._id.toString(),
        textbookTitle: book.title,
        pageNumber: entry.chunk.pageNumber,
        chapterOrder: entry.chunk.chapterOrder ?? null,
        heading: entry.chunk.heading,
        content: entry.chunk.content,
        score: Number(entry.score.toFixed(4)),
      });
    }

    selected.sort((a, b) => a.pageNumber - b.pageNumber);

    return selected;
  }
}

function tokenizeForSearch(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((token) => token.length >= 2),
    ),
  );
}

function scoreLexicalMatch(
  queryTokens: string[],
  chunk: TextbookChunkDocument,
): number {
  if (queryTokens.length === 0) {
    return 0;
  }

  const lowerContent = chunk.content.toLowerCase();
  const lowerHeading = chunk.heading.toLowerCase();
  const keywordSet = new Set(chunk.keywords);

  let hits = 0;

  for (const token of queryTokens) {
    if (lowerHeading.includes(token)) {
      hits += 1.6;
    } else if (keywordSet.has(token)) {
      hits += 1.3;
    } else if (lowerContent.includes(token)) {
      hits += 1.0;
    }
  }

  return Math.min(1, hits / Math.max(1, queryTokens.length * 1.1));
}
