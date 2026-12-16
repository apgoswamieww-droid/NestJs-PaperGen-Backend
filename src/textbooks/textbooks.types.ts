import type {
  TextbookBoard,
  TextbookChapterRange,
  TextbookIngestionStatus,
  TextbookLanguage,
  TextbookMaterialType,
  TextbookScope,
} from '../schemas/textbook.schema.js';

export interface TextbookSummary {
  id: string;
  scope: TextbookScope;
  tenantId: string | null;
  tenantName: string | null;
  title: string;
  board: TextbookBoard;
  language: TextbookLanguage;
  materialType: TextbookMaterialType;
  standardOrder: number;
  subjectName: string;
  subjectKey: string;
  editionYear: string;
  fileName: string;
  fileSizeBytes: number;
  storageDriver: 'local' | 's3';
  storageBucket: string;
  totalPages: number;
  processedPages: number;
  ocrPagesCount: number;
  chunkCount: number;
  ingestionStatus: TextbookIngestionStatus;
  ingestionProgress: number;
  errorMessage: string;
  chaptersMap: TextbookChapterRange[];
  createdAt: string;
  updatedAt: string;
}

export interface TextbooksPage {
  items: TextbookSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface RetrievedTextbookChunk {
  chunkId: string;
  textbookId: string;
  textbookTitle: string;
  pageNumber: number;
  chapterOrder: number | null;
  heading: string;
  content: string;
  score: number;
}

export interface RetrieveTextbookContextInput {
  textbookId: string;
  tenantId: string | null;
  queryText: string;
  chapterOrder?: number | null;
  pageStart?: number | null;
  pageEnd?: number | null;
  topK?: number;
}
