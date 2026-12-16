import {
  sanitizePdfFileName,
  sanitizePrintableHtml,
} from './paper-pdf.service.js';

describe('paper-pdf.service helpers', () => {
  it('strips scripts, iframes, and inline handlers from printable HTML', () => {
    const dirty =
      '<div><h1>Exam</h1><script>alert(1)</script><p onclick="evil()">Q1</p><a href="javascript:xss()">x</a></div>';
    const clean = sanitizePrintableHtml(dirty);

    expect(clean).toContain('<h1>Exam</h1>');
    expect(clean).toContain('<p>Q1</p>');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('javascript:');
  });

  it('normalizes downloaded PDF file names cleanly', () => {
    expect(sanitizePdfFileName('PG 2026 / Set A', 'fallback')).toBe(
      'PG-2026-Set-A.pdf',
    );
    expect(sanitizePdfFileName('paper.pdf', 'fallback')).toBe('paper.pdf');
    expect(sanitizePdfFileName('', 'PG-001')).toBe('PG-001.pdf');
  });
});
