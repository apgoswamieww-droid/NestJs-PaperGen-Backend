export interface QuantizedInt8Vector {
  buffer: Buffer;
  scale: number;
  dim: number;
}

export function l2Normalize(values: readonly number[]): number[] {
  let sumSq = 0;

  for (const val of values) {
    sumSq += val * val;
  }

  const norm = Math.sqrt(sumSq);

  if (norm === 0 || !Number.isFinite(norm)) {
    return values.map(() => 0);
  }

  return values.map((val) => val / norm);
}

export function quantizeVectorToInt8(
  vector: readonly number[],
): QuantizedInt8Vector {
  if (vector.length === 0) {
    return { buffer: Buffer.alloc(0), scale: 1, dim: 0 };
  }

  const normalized = l2Normalize(vector);
  let maxAbs = 0;

  for (const val of normalized) {
    const abs = Math.abs(val);

    if (abs > maxAbs) {
      maxAbs = abs;
    }
  }

  const scale = maxAbs > 0 ? maxAbs / 127 : 1;
  const int8 = new Int8Array(normalized.length);

  for (let i = 0; i < normalized.length; i += 1) {
    const q = Math.round((normalized[i] ?? 0) / scale);

    int8[i] = Math.max(-127, Math.min(127, q));
  }

  return {
    buffer: Buffer.from(int8.buffer, int8.byteOffset, int8.byteLength),
    scale,
    dim: normalized.length,
  };
}

export function cosineSimilarityWithInt8(
  queryNormalized: readonly number[],
  buffer: Buffer,
  scale: number,
): number {
  const dim = queryNormalized.length;

  if (dim === 0 || buffer.length !== dim || scale <= 0) {
    return 0;
  }

  const int8 = new Int8Array(buffer.buffer, buffer.byteOffset, dim);
  let dot = 0;
  let normSq = 0;

  for (let i = 0; i < dim; i += 1) {
    const reconstructed = (int8[i] ?? 0) * scale;

    dot += (queryNormalized[i] ?? 0) * reconstructed;
    normSq += reconstructed * reconstructed;
  }

  const denom = Math.sqrt(normSq);

  if (denom === 0 || !Number.isFinite(denom)) {
    return 0;
  }

  return Math.max(-1, Math.min(1, dot / denom));
}
