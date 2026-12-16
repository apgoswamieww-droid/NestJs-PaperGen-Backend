import type {
  TextbookChapterRange,
  TextbookLanguage,
} from '../schemas/textbook.schema.js';
import { buildChapterEquivalenceKey } from '../school/shared/bilingual.utils.js';

export interface ExtractedPageContent {
  pageNumber: number;
  text: string;
  usedOcr: boolean;
}

export interface ChunkDraft {
  chapterOrder: number | null;
  equivalenceKey: string | null;
  pageNumber: number;
  chunkIndex: number;
  heading: string;
  content: string;
  tokenEstimate: number;
  keywords: string[];
}

const GUJARATI_DIGITS: Record<string, string> = {
  '૦': '0',
  '૧': '1',
  '૨': '2',
  '૩': '3',
  '૪': '4',
  '૫': '5',
  '૬': '6',
  '૭': '7',
  '૮': '8',
  '૯': '9',
};

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'that',
  'this',
  'with',
  'from',
  'into',
  'have',
  'which',
  'when',
  'where',
  'what',
  'there',
  'their',
  'about',
  'these',
  'those',
  'been',
  'અને',
  'માટે',
  'પરથી',
  'તેથી',
  'અથવા',
  'તથા',
  'છે',
  'હતું',
]);

export function parseLocalizedDigits(value: string): number {
  const ascii = value.replace(/[૦-૯]/g, (ch) => GUJARATI_DIGITS[ch] ?? ch);
  const parsed = Number.parseInt(ascii, 10);

  return Number.isFinite(parsed) ? parsed : 0;
}

export function detectChapterRanges(
  pages: ExtractedPageContent[],
  standardOrder: number,
  subjectOrderFallback = 1,
): TextbookChapterRange[] {
  if (pages.length === 0) {
    return [];
  }

  const hits: Array<{ order: number; title: string; startPage: number }> = [];
  const seenOrders = new Set<number>();

  for (const page of pages) {
    const lines = page.text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .slice(0, 12);

    for (const line of lines) {
      const enMatch =
        /^(?:chapter|unit|lesson)\s*[-–—:.]?\s*(\d{1,2})\b\s*[-–—:.]?\s*(.*)$/i.exec(
          line,
        );
      const guMatch =
        /^(?:પ્રકરણ|પાઠ|એકમ)\s*[-–—:.]?\s*([0-9૦-૯]{1,2})\b\s*[-–—:.]?\s*(.*)$/i.exec(
          line,
        );
      const match = enMatch ?? guMatch;

      if (!match) {
        continue;
      }

      const order = parseLocalizedDigits(match[1] ?? '');

      if (order >= 1 && order <= 200 && !seenOrders.has(order)) {
        const subtitle = (match[2] ?? '').trim();
        const title = subtitle !== '' ? subtitle : line;

        seenOrders.add(order);
        hits.push({
          order,
          title: title.slice(0, 140),
          startPage: page.pageNumber,
        });
        break;
      }
    }
  }

  if (hits.length === 0) {
    return [
      {
        chapterOrder: 1,
        title: 'Chapter 1 / Full Document',
        equivalenceKey: buildChapterEquivalenceKey(
          standardOrder,
          subjectOrderFallback,
          1,
        ),
        startPage: 1,
        endPage: pages[pages.length - 1]!.pageNumber,
        chunkCount: 0,
      },
    ];
  }

  hits.sort((a, b) => a.startPage - b.startPage || a.order - b.order);

  const lastPage = pages[pages.length - 1]!.pageNumber;

  return hits.map((hit, idx) => {
    const next = hits[idx + 1];
    const endPage = next
      ? Math.max(hit.startPage, next.startPage - 1)
      : lastPage;

    return {
      chapterOrder: hit.order,
      title: hit.title,
      equivalenceKey: buildChapterEquivalenceKey(
        standardOrder,
        subjectOrderFallback,
        hit.order,
      ),
      startPage: hit.startPage,
      endPage,
      chunkCount: 0,
    };
  });
}

export function chunkTextbookPages(
  pages: ExtractedPageContent[],
  chaptersMap: TextbookChapterRange[],
  targetChars = 1800,
  overlapChars = 240,
): ChunkDraft[] {
  const drafts: ChunkDraft[] = [];
  let globalChunkIndex = 0;

  for (const page of pages) {
    const cleaned = cleanPageText(page.text);

    if (cleaned.length < 25) {
      continue;
    }

    const chapter = findChapterForPage(chaptersMap, page.pageNumber);
    const heading = detectPageHeading(cleaned, chapter?.title ?? '');
    const slices = splitTextIntoOverlappingChunks(
      cleaned,
      targetChars,
      overlapChars,
    );

    for (const slice of slices) {
      if (slice.trim().length < 20) {
        continue;
      }

      drafts.push({
        chapterOrder: chapter?.chapterOrder ?? null,
        equivalenceKey: chapter?.equivalenceKey ?? null,
        pageNumber: page.pageNumber,
        chunkIndex: globalChunkIndex,
        heading,
        content: slice,
        tokenEstimate: Math.max(1, Math.ceil(slice.length / 4)),
        keywords: extractKeywords(slice),
      });
      globalChunkIndex += 1;
    }
  }

  return drafts;
}

export function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));

  const counts = new Map<string, number>();

  for (const word of words) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([word]) => word);
}

export function assessPageTextQuality(
  rawText: string,
  language: TextbookLanguage,
): { cleanText: string; needsOcr: boolean } {
  const normalized = cleanPageText(rawText);
  const meaningfulChars = normalized.replace(
    /[\s\d.,;:!?()[\]{}\-–—/_\\]/g,
    '',
  );

  if (meaningfulChars.length < 40) {
    return { cleanText: normalized, needsOcr: true };
  }

  if (language === 'gu') {
    const gujaratiChars = (normalized.match(/[\u0A80-\u0AFF]/g) ?? []).length;
    const ratio = gujaratiChars / meaningfulChars.length;

    // Legacy non-Unicode Gujarati fonts decode to Latin garbage with almost zero \u0A80-\u0AFF characters.
    if (ratio < 0.12) {
      return { cleanText: normalized, needsOcr: true };
    }
  }

  return { cleanText: normalized, needsOcr: false };
}

function cleanPageText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function findChapterForPage(
  chaptersMap: TextbookChapterRange[],
  pageNumber: number,
): TextbookChapterRange | undefined {
  return chaptersMap.find(
    (entry) => pageNumber >= entry.startPage && pageNumber <= entry.endPage,
  );
}

function detectPageHeading(text: string, fallback: string): string {
  const firstLine =
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length >= 4 && line.length <= 120) ?? '';

  return firstLine !== '' ? firstLine.slice(0, 120) : fallback.slice(0, 120);
}

function splitTextIntoOverlappingChunks(
  text: string,
  targetChars: number,
  overlapChars: number,
): string[] {
  if (text.length <= targetChars) {
    return [text];
  }

  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  const chunks: string[] = [];
  let buffer = '';

  const flushWithOverlap = (current: string): string => {
    chunks.push(current.trim());

    if (overlapChars <= 0) {
      return '';
    }

    return current.slice(Math.max(0, current.length - overlapChars)).trim();
  };

  for (const para of paragraphs) {
    if (para.length > targetChars) {
      if (buffer.trim() !== '') {
        buffer = flushWithOverlap(buffer);
      }

      let cursor = 0;

      while (cursor < para.length) {
        const end = Math.min(para.length, cursor + targetChars);
        const slice = para.slice(cursor, end).trim();

        if (slice.length > 0) {
          chunks.push(slice);
        }

        if (end >= para.length) {
          break;
        }

        cursor = Math.max(cursor + 1, end - overlapChars);
      }

      buffer = '';
      continue;
    }

    const candidate = buffer === '' ? para : `${buffer}\n\n${para}`;

    if (candidate.length > targetChars && buffer !== '') {
      const carry = flushWithOverlap(buffer);

      buffer = carry === '' ? para : `${carry}\n\n${para}`;
    } else {
      buffer = candidate;
    }
  }

  if (buffer.trim() !== '') {
    chunks.push(buffer.trim());
  }

  return chunks;
}
