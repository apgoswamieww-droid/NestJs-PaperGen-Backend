const MATH_SEGMENT_PATTERN =
  /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$(?!\s)(?:\\\$|[^\n$])*?(?<!\s|\\)\$/g;

const PLACEHOLDER_PATTERN = /\[\[\s*MATH_(\d+)\s*\]\]/g;

export interface MaskedMathResult {
  masked: string;
  tokens: string[];
}

/**
 * Replaces LaTeX math segments (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`) with
 * indexed placeholders sharing a single `tokens` array across a question payload.
 */
export function maskMathSegments(
  input: string,
  tokens: string[] = [],
): MaskedMathResult {
  if (input === '') {
    return { masked: '', tokens };
  }

  const masked = input.replace(MATH_SEGMENT_PATTERN, (segment) => {
    const index = tokens.length;

    tokens.push(segment);

    return `[[MATH_${index}]]`;
  });

  return { masked, tokens };
}

/**
 * Restores `[[MATH_N]]` placeholders back to their original LaTeX segments.
 */
export function restoreMathSegments(
  translated: string,
  tokens: readonly string[],
): string {
  if (translated === '' || tokens.length === 0) {
    return translated;
  }

  return translated.replace(PLACEHOLDER_PATTERN, (match, rawIndex: string) => {
    const index = Number(rawIndex);

    return Number.isInteger(index) && index >= 0 && index < tokens.length
      ? tokens[index]
      : match;
  });
}
