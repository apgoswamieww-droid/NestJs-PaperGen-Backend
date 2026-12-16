import { describe, expect, it } from 'vitest';
import {
  assessPageTextQuality,
  chunkTextbookPages,
  detectChapterRanges,
} from './textbook-chunker.js';

describe('textbook-chunker', () => {
  it('flags scanned or non-Unicode garbled Gujarati pages for OCR fallback', () => {
    expect(assessPageTextQuality('   12   ', 'en').needsOcr).toBe(true);
    expect(
      assessPageTextQuality(
        'This is clean digital NCERT physics text explaining Newton laws of motion in detail.',
        'en',
      ).needsOcr,
    ).toBe(false);

    expect(
      assessPageTextQuality(
        'çËÃ» 1 ½ÖÓ¾Ö ¿ÖãÖ ÃÖÓ³ÖÖ¾ÖÖ LMG Arun legacy non unicode garbled characters everywhere',
        'gu',
      ).needsOcr,
    ).toBe(true);

    expect(
      assessPageTextQuality(
        'ન્યુટનનો ગતિનો બીજો નિયમ જણાવે છે કે પદાર્થના વેગમાનમાં થતા ફેરફારનો દર તેના પર લાગતા બળના સમપ્રમાણમાં હોય છે.',
        'gu',
      ).needsOcr,
    ).toBe(false);
  });

  it('detects English and Gujarati chapter page ranges and creates overlapping chunks', () => {
    const pages = [
      {
        pageNumber: 1,
        text: 'Chapter 1 Laws of Motion\nInertia is the natural tendency of an object.',
        usedOcr: false,
      },
      {
        pageNumber: 2,
        text: 'Newton second law defines force as $F = ma$. '.repeat(60),
        usedOcr: false,
      },
      {
        pageNumber: 3,
        text: 'પ્રકરણ 2 કાર્ય, ઊર્જા અને પાવર\nકાર્ય એટલે બળ અને સ્થાનાંતરનો ગુણાકાર.',
        usedOcr: false,
      },
    ];

    const ranges = detectChapterRanges(pages, 11, 1);

    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toMatchObject({
      chapterOrder: 1,
      startPage: 1,
      endPage: 2,
    });
    expect(ranges[1]).toMatchObject({
      chapterOrder: 2,
      startPage: 3,
      endPage: 3,
    });

    const chunks = chunkTextbookPages(pages, ranges, 900, 120);

    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks[0]?.chapterOrder).toBe(1);
    expect(chunks[chunks.length - 1]?.chapterOrder).toBe(2);
  });
});
