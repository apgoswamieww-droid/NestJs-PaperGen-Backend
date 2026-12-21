const MAX_SVG_LENGTH = 24_000;

const STRIP_WITH_CONTENT =
  /<(script|style|foreignObject|iframe|object|embed|audio|video|canvas|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi;

const ALLOWED_TAGS = new Set([
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polygon',
  'polyline',
  'text',
  'tspan',
  'defs',
  'marker',
  'lineargradient',
  'radialgradient',
  'stop',
  'title',
  'desc',
]);

const ALLOWED_ATTRS = new Set([
  'xmlns',
  'viewbox',
  'width',
  'height',
  'preserveaspectratio',
  'id',
  'class',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'dx',
  'dy',
  'd',
  'points',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'opacity',
  'font-size',
  'font-weight',
  'font-family',
  'font-style',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'transform',
  'marker-end',
  'marker-start',
  'marker-mid',
  'markerwidth',
  'markerheight',
  'markerunits',
  'refx',
  'refy',
  'orient',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientunits',
  'spreadmethod',
]);

const URL_REFERENCE_ATTRS = new Set([
  'marker-end',
  'marker-start',
  'marker-mid',
  'fill',
  'stroke',
]);

function sanitizeAttrValue(attrName: string, rawVal: string): string | null {
  const val = rawVal.trim();
  const lower = val.toLowerCase();

  if (
    lower.includes('javascript:') ||
    lower.includes('vbscript:') ||
    lower.includes('data:') ||
    lower.includes('<') ||
    lower.includes('>')
  ) {
    return null;
  }

  if (lower.includes('url(')) {
    // Allow only local SVG #id references like url(#arrow)
    const cleanUrlMatch = /^url\(\s*#[a-zA-Z0-9_-]+\s*\)$/i.test(val);
    if (!cleanUrlMatch && URL_REFERENCE_ATTRS.has(attrName)) {
      return null;
    }
    if (!cleanUrlMatch) {
      return null;
    }
  }

  if (attrName === 'xmlns') {
    return 'http://www.w3.org/2000/svg';
  }

  return val;
}

function cleanAttributes(rawAttrs: string, isRootSvg: boolean): string {
  const cleaned: string[] = [];
  const attrRegex =
    /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let hasViewBox = false;
  let hasXmlns = false;

  for (const match of rawAttrs.matchAll(attrRegex)) {
    const rawName = match[1]!;
    const attrName = rawName.toLowerCase();

    if (attrName.startsWith('on') || !ALLOWED_ATTRS.has(attrName)) {
      continue;
    }

    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    const safeVal = sanitizeAttrValue(attrName, rawVal);

    if (safeVal === null) {
      continue;
    }

    if (attrName === 'viewbox') {
      hasViewBox = true;
      cleaned.push(`viewBox="${safeVal.replace(/"/g, '&quot;')}"`);
      continue;
    }

    if (attrName === 'xmlns') {
      hasXmlns = true;
    }

    cleaned.push(`${rawName}="${safeVal.replace(/"/g, '&quot;')}"`);
  }

  if (isRootSvg) {
    if (!hasXmlns) {
      cleaned.unshift('xmlns="http://www.w3.org/2000/svg"');
    }
    if (!hasViewBox) {
      cleaned.push('viewBox="0 0 360 220"');
    }
  }

  return cleaned.length > 0 ? ` ${cleaned.join(' ')}` : '';
}

export function sanitizeFigureSvg(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== 'string') {
    return null;
  }

  const trimmed = raw
    .trim()
    .replace(/^```(?:svg|xml)?\s*/i, '')
    .replace(/\s*```$/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const startIdx = trimmed.search(/<svg\b/i);
  const endIdx = trimmed.toLowerCase().lastIndexOf('</svg>');

  if (startIdx < 0 || endIdx <= startIdx) {
    return null;
  }

  const slice = trimmed
    .slice(startIdx, endIdx + '</svg>'.length)
    .replace(STRIP_WITH_CONTENT, '');

  const sanitized = slice.replace(
    /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*?)(\/?)>/g,
    (
      _full,
      closingSlash: string,
      tagName: string,
      attrs: string,
      selfClosing: string,
    ) => {
      const lowerTag = tagName.toLowerCase();

      if (!ALLOWED_TAGS.has(lowerTag)) {
        return '';
      }

      if (closingSlash === '/') {
        return `</${tagName}>`;
      }

      const safeAttrs = cleanAttributes(attrs, lowerTag === 'svg');
      const endSlash = selfClosing === '/' ? ' /' : '';

      return `<${tagName}${safeAttrs}${endSlash}>`;
    },
  );

  const normalized = sanitized.trim();

  if (
    !normalized.toLowerCase().startsWith('<svg') ||
    !normalized.toLowerCase().endsWith('</svg>') ||
    normalized.length > MAX_SVG_LENGTH
  ) {
    return null;
  }

  return normalized;
}
