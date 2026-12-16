import { describe, expect, it } from 'vitest';
import {
  cosineSimilarityWithInt8,
  l2Normalize,
  quantizeVectorToInt8,
} from './quantization.js';

describe('quantization', () => {
  it('compresses float embeddings into Int8 buffers while preserving high cosine accuracy', () => {
    const v1 = l2Normalize(
      Array.from({ length: 64 }, (_, i) => Math.sin(i + 1)),
    );
    const v2 = l2Normalize(
      Array.from({ length: 64 }, (_, i) => Math.sin(i + 1) + 0.05),
    );
    const v3 = l2Normalize(
      Array.from({ length: 64 }, (_, i) => Math.cos(i * 3)),
    );

    const q1 = quantizeVectorToInt8(v1);

    expect(q1.buffer.length).toBe(64);
    expect(cosineSimilarityWithInt8(v1, q1.buffer, q1.scale)).toBeGreaterThan(
      0.99,
    );
    expect(cosineSimilarityWithInt8(v2, q1.buffer, q1.scale)).toBeGreaterThan(
      0.95,
    );
    expect(cosineSimilarityWithInt8(v3, q1.buffer, q1.scale)).toBeLessThan(0.4);
  });
});
