import { sanitizeFigureSvg } from './figure-svg.sanitizer.js';

describe('sanitizeFigureSvg', () => {
  it('preserves valid geometry, text, defs, and local marker references', () => {
    const raw = `
      \`\`\`svg
      <svg viewBox="0 0 320 200">
        <defs><marker id="arrow" refX="6" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#0f172a"/></marker></defs>
        <line x1="20" y1="150" x2="260" y2="150" stroke="#0f172a" stroke-width="2" marker-end="url(#arrow)" />
        <text x="140" y="170" text-anchor="middle" font-size="14">A = 60°</text>
      </svg>
      \`\`\`
    `;

    const clean = sanitizeFigureSvg(raw);

    expect(clean).not.toBeNull();
    expect(clean).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(clean).toContain('viewBox="0 0 320 200"');
    expect(clean).toContain('marker-end="url(#arrow)"');
    expect(clean).toContain('A = 60°');
  });

  it('strips script tags, event handlers, foreignObject, and javascript URLs', () => {
    const malicious = `
      <svg viewBox="0 0 100 100" onload="alert(1)">
        <script>alert("xss")</script>
        <foreignObject width="50" height="50"><div>bad</div></foreignObject>
        <circle cx="50" cy="50" r="30" onclick="steal()" fill="url(https://evil.com/x)" />
      </svg>
    `;

    const clean = sanitizeFigureSvg(malicious);

    expect(clean).not.toBeNull();
    expect(clean).not.toContain('script');
    expect(clean).not.toContain('foreignObject');
    expect(clean).not.toContain('onload');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('evil.com');
    expect(clean).toContain('<circle cx="50" cy="50" r="30"');
  });

  it('returns null when no valid svg element is present', () => {
    expect(sanitizeFigureSvg('plain text without svg')).toBeNull();
    expect(sanitizeFigureSvg(null)).toBeNull();
  });
});
