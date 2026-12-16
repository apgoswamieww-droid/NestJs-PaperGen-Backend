import type { ConfigService } from '@nestjs/config';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PdfExtractorService, resolvePdfJsAssetUrls } from './pdf-extractor.js';

function buildSamplePdf(textLines: string[]): Buffer {
  const objects: string[] = [];
  const addObject = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObject('');
  const pagesId = addObject('');
  const fontId = addObject(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  );
  const stream = [
    'BT',
    '/F1 12 Tf',
    '50 740 Td',
    ...textLines.map((line, i) =>
      i === 0 ? `(${line}) Tj` : `0 -18 Td (${line}) Tj`,
    ),
    'ET',
  ].join('\n');
  const contentId = addObject(
    `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`,
  );
  const pageId = addObject(
    `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
  );

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Count 1 /Kids [${pageId} 0 R] >>`;

  let output = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(output, 'ascii'));
    output += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefStart = Buffer.byteLength(output, 'ascii');
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    output += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  output += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(output, 'ascii');
}

describe('PdfExtractorService & pdfjs asset resolution', () => {
  it('resolves valid pdfjs-dist wasm, cmaps, standard_fonts, and iccs directories with trailing slash', () => {
    const urls = resolvePdfJsAssetUrls();

    expect(urls.cMapPacked).toBe(true);
    expect(urls.wasmUrl.endsWith('/')).toBe(true);
    expect(urls.cMapUrl.endsWith('/')).toBe(true);
    expect(urls.standardFontDataUrl.endsWith('/')).toBe(true);
    expect(urls.iccUrl.endsWith('/')).toBe(true);

    expect(existsSync(`${urls.wasmUrl}jbig2.wasm`)).toBe(true);
    expect(existsSync(`${urls.wasmUrl}openjpeg.wasm`)).toBe(true);
    expect(existsSync(`${urls.wasmUrl}qcms_bg.wasm`)).toBe(true);
    expect(existsSync(`${urls.iccUrl}CGATS001Compat-v2-micro.icc`)).toBe(true);
  });

  it('extracts text cleanly using configured pdfjs-dist asset URLs', async () => {
    const configService = {
      get: (key: string) => (key === 'rag.ocrMaxPages' ? 300 : undefined),
    } as unknown as ConfigService;

    const service = new PdfExtractorService(configService);
    const pdf = buildSamplePdf([
      'Chapter 1: Laws of Motion and Force',
      'Newton first law states that an object remains at rest unless acted on by external force.',
    ]);

    const result = await service.extractPages(pdf, 'en');

    expect(result.totalPages).toBe(1);
    expect(result.ocrPagesCount).toBe(0);
    expect(result.pages[0]?.text).toContain('Laws of Motion');
  });
});
