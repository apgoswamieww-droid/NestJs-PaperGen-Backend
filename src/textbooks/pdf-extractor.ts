import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { TextbookLanguage } from '../schemas/textbook.schema.js';
import {
  assessPageTextQuality,
  type ExtractedPageContent,
} from './textbook-chunker.js';

export interface PdfJsAssetUrls {
  wasmUrl: string;
  cMapUrl: string;
  cMapPacked: boolean;
  standardFontDataUrl: string;
  iccUrl: string;
}

export function resolvePdfJsAssetUrls(): PdfJsAssetUrls {
  const require = createRequire(import.meta.url);
  const pkgRoot = dirname(require.resolve('pdfjs-dist/package.json'));
  const toTrailingSlashDir = (sub: string): string =>
    `${join(pkgRoot, sub).replace(/\\/g, '/')}/`;

  return {
    wasmUrl: toTrailingSlashDir('wasm'),
    cMapUrl: toTrailingSlashDir('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: toTrailingSlashDir('standard_fonts'),
    iccUrl: toTrailingSlashDir('iccs'),
  };
}

export interface PdfExtractionProgress {
  stage: 'extracting' | 'ocr_processing';
  processedPages: number;
  totalPages: number;
  ocrPagesCount: number;
}

export interface PdfExtractionResult {
  totalPages: number;
  ocrPagesCount: number;
  pages: ExtractedPageContent[];
}

interface TextContentItem {
  str?: string;
  hasEOL?: boolean;
}

@Injectable()
export class PdfExtractorService {
  private readonly logger = new Logger(PdfExtractorService.name);

  constructor(private readonly configService: ConfigService) {}

  async extractPages(
    pdfBuffer: Buffer,
    language: TextbookLanguage,
    onProgress?: (progress: PdfExtractionProgress) => Promise<void> | void,
  ): Promise<PdfExtractionResult> {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const assets = resolvePdfJsAssetUrls();
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(pdfBuffer),
      useSystemFonts: true,
      disableFontFace: true,
      ...assets,
    });

    const doc = await loadingTask.promise;
    const totalPages = doc.numPages;
    const rawPages: Array<{
      pageNumber: number;
      cleanText: string;
      needsOcr: boolean;
    }> = [];

    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);

      try {
        const textContent = await page.getTextContent();
        const rawText = collectTextItems(
          textContent.items as TextContentItem[],
        );
        const quality = assessPageTextQuality(rawText, language);

        rawPages.push({
          pageNumber,
          cleanText: quality.cleanText,
          needsOcr: quality.needsOcr,
        });
      } finally {
        page.cleanup();
      }

      if (pageNumber % 10 === 0 || pageNumber === totalPages) {
        await onProgress?.({
          stage: 'extracting',
          processedPages: pageNumber,
          totalPages,
          ocrPagesCount: 0,
        });
      }
    }

    const ocrCandidates = rawPages.filter((p) => p.needsOcr);
    const maxOcrPages =
      this.configService.get<number>('rag.ocrMaxPages') ?? 300;
    const ocrTargets = ocrCandidates.slice(0, maxOcrPages);

    if (ocrCandidates.length > maxOcrPages) {
      this.logger.warn(
        `OCR limited to first ${maxOcrPages} of ${ocrCandidates.length} scanned pages; increase RAG_OCR_MAX_PAGES if needed.`,
      );
    }

    let ocrPagesCount = 0;

    if (ocrTargets.length > 0) {
      ocrPagesCount = await this.applyOcrFallback(
        doc,
        rawPages,
        ocrTargets.map((item) => item.pageNumber),
        language,
        totalPages,
        onProgress,
      );
    }

    await loadingTask.destroy().catch(() => undefined);

    const pages: ExtractedPageContent[] = rawPages.map((entry) => ({
      pageNumber: entry.pageNumber,
      text: entry.cleanText,
      usedOcr: entry.needsOcr && entry.cleanText.length > 0,
    }));

    return {
      totalPages,
      ocrPagesCount,
      pages,
    };
  }

  private async applyOcrFallback(
    doc: { getPage: (pageNumber: number) => Promise<unknown> },
    rawPages: Array<{
      pageNumber: number;
      cleanText: string;
      needsOcr: boolean;
    }>,
    targetPageNumbers: number[],
    language: TextbookLanguage,
    totalPages: number,
    onProgress?: (progress: PdfExtractionProgress) => Promise<void> | void,
  ): Promise<number> {
    let ocrCount = 0;

    try {
      const [{ createCanvas }, { createWorker, OEM }] = await Promise.all([
        import('@napi-rs/canvas'),
        import('tesseract.js'),
      ]);
      const langCode = language === 'gu' ? 'eng+guj' : 'eng';
      const spawnOcrWorker = async () => {
        const instance = await createWorker(langCode, OEM.LSTM_ONLY, {
          errorHandler: (err: unknown) => {
            this.logger.warn(
              `Tesseract worker error: ${err instanceof Error ? err.message : String(err)}`,
            );
          },
        });

        await instance.setParameters({ user_defined_dpi: '300' });
        return instance;
      };

      let worker = await spawnOcrWorker();
      let pagesSinceRecycle = 0;

      try {
        for (const pageNumber of targetPageNumbers) {
          if (pagesSinceRecycle >= 20) {
            await worker.terminate().catch(() => undefined);
            worker = await spawnOcrWorker();
            pagesSinceRecycle = 0;
          }

          const pageObj = (await doc.getPage(pageNumber)) as {
            getViewport: (opts: { scale: number }) => {
              width: number;
              height: number;
            };
            render: (params: Record<string, unknown>) => {
              promise: Promise<void>;
            };
            cleanup?: () => void;
          };

          try {
            const baseViewport = pageObj.getViewport({ scale: 1 });
            const maxDim = Math.max(baseViewport.width, baseViewport.height, 1);
            const scale = Math.min(2.0, Math.max(1.0, 2200 / maxDim));
            const viewport = pageObj.getViewport({ scale });
            const width = Math.max(1, Math.ceil(viewport.width));
            const height = Math.max(1, Math.ceil(viewport.height));
            const canvas = createCanvas(width, height);
            const ctx = canvas.getContext('2d');

            // Scanned/alpha PDFs render poorly over transparent canvas pixels; paint solid white first.
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, width, height);

            await pageObj.render({
              canvasContext: ctx,
              canvas,
              viewport,
            }).promise;

            const pngBuffer = canvas.toBuffer('image/png');
            const {
              data: { text },
            } = await worker.recognize(pngBuffer);
            const trimmed = text.trim();

            if (trimmed.length > 0) {
              const target = rawPages[pageNumber - 1];

              if (target) {
                target.cleanText = trimmed;
                ocrCount += 1;
              }
            }

            pagesSinceRecycle += 1;
          } catch (pageError: unknown) {
            this.logger.warn(
              `OCR failed on page ${pageNumber}; recycling worker: ${pageError instanceof Error ? pageError.message : String(pageError)}`,
            );
            await worker.terminate().catch(() => undefined);
            worker = await spawnOcrWorker();
            pagesSinceRecycle = 0;
          } finally {
            pageObj.cleanup?.();
          }

          await onProgress?.({
            stage: 'ocr_processing',
            processedPages: pageNumber,
            totalPages,
            ocrPagesCount: ocrCount,
          });
        }
      } finally {
        await worker.terminate().catch(() => undefined);
      }
    } catch (error: unknown) {
      this.logger.warn(
        `OCR fallback skipped due to environment error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return ocrCount;
  }
}

function collectTextItems(items: TextContentItem[]): string {
  const parts: string[] = [];

  for (const item of items) {
    if (typeof item.str === 'string') {
      parts.push(item.str);
      parts.push(item.hasEOL ? '\n' : ' ');
    }
  }

  return parts.join('');
}
