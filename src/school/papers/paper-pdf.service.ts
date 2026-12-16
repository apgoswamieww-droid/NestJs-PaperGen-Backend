import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const CANDIDATE_BROWSER_PATHS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
];

export function sanitizePrintableHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>.*?<\/iframe>/gi, '')
    .replace(/<(object|embed|meta)\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, 'blocked:');
}

export function sanitizePdfFileName(
  requested: string | undefined,
  fallbackBase: string,
): string {
  const source = (requested ?? fallbackBase).trim() || fallbackBase;
  const cleaned = source
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

  return `${cleaned || 'question-paper'}.pdf`;
}

export function resolveHeadlessBrowserPath(
  envPath: string | undefined = process.env['PDF_BROWSER_PATH'],
): string | null {
  if (envPath && existsSync(envPath)) {
    return envPath;
  }

  for (const candidate of CANDIDATE_BROWSER_PATHS) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

@Injectable()
export class PaperPdfService {
  async renderHtmlToPdf(rawHtml: string): Promise<Buffer> {
    const browserPath = resolveHeadlessBrowserPath();

    if (!browserPath) {
      throw new ServiceUnavailableException(
        'PDF browser engine (Chrome or Edge) was not found on the server. Use Print -> Save as PDF instead.',
      );
    }

    const workDir = await mkdtemp(join(tmpdir(), 'pg-paper-pdf-'));
    const htmlPath = join(workDir, `sheet-${randomUUID().slice(0, 8)}.html`);
    const pdfPath = join(workDir, `paper-${randomUUID().slice(0, 8)}.pdf`);
    const userDataDir = join(workDir, 'profile');

    try {
      const sanitized = sanitizePrintableHtml(rawHtml);
      await writeFile(htmlPath, sanitized, 'utf8');

      await execFileAsync(
        browserPath,
        [
          '--headless=new',
          '--disable-gpu',
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--no-pdf-header-footer',
          '--virtual-time-budget=3000',
          `--user-data-dir=${userDataDir}`,
          `--print-to-pdf=${pdfPath}`,
          pathToFileURL(htmlPath).href,
        ],
        { timeout: 30_000, windowsHide: true },
      );

      return await readFile(pdfPath);
    } catch (error: unknown) {
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }

      const detail =
        error instanceof Error ? error.message : 'PDF rendering failed.';
      throw new ServiceUnavailableException(
        `Could not generate PDF automatically (${detail}). Use Print -> Save as PDF instead.`,
      );
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(
        () => undefined,
      );
    }
  }
}
