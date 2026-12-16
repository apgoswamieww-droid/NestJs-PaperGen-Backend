import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { l2Normalize } from './quantization.js';

export interface EmbeddingResult {
  vector: number[];
  dim: number;
  provider: 'local_transformers' | 'lexical_hash';
}

type FeatureExtractor = (
  text: string,
  options?: { pooling?: string; normalize?: boolean },
) => Promise<{ data: Float32Array | number[] }>;

const LEXICAL_HASH_DIM = 256;

@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name);
  private extractorPromise: Promise<FeatureExtractor | null> | null = null;
  private modelUnavailable = false;

  constructor(private readonly configService: ConfigService) {}

  async embedText(text: string): Promise<EmbeddingResult> {
    const clean = text.trim();

    if (clean === '') {
      return {
        vector: Array.from({ length: LEXICAL_HASH_DIM }, () => 0),
        dim: LEXICAL_HASH_DIM,
        provider: 'lexical_hash',
      };
    }

    const mode =
      this.configService.get<string>('rag.embeddingProvider') ?? 'auto';

    if (mode !== 'lexical_only' && !this.modelUnavailable) {
      const extractor = await this.loadExtractor();

      if (extractor) {
        try {
          const output = await extractor(clean.slice(0, 2000), {
            pooling: 'mean',
            normalize: true,
          });
          const vec = Array.from(output.data);

          return {
            vector: l2Normalize(vec),
            dim: vec.length,
            provider: 'local_transformers',
          };
        } catch (error: unknown) {
          this.modelUnavailable = true;
          this.logger.warn(
            `Local transformer embedding failed, using multilingual lexical hash fallback: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    const hashVec = embedLexicalHashVector(clean, LEXICAL_HASH_DIM);

    return {
      vector: hashVec,
      dim: LEXICAL_HASH_DIM,
      provider: 'lexical_hash',
    };
  }

  private async loadExtractor(): Promise<FeatureExtractor | null> {
    if (this.extractorPromise) {
      return this.extractorPromise;
    }

    this.extractorPromise = (async () => {
      try {
        const cacheDir = resolve('.cache/transformers');

        mkdirSync(cacheDir, { recursive: true });
        const transformers = await import('@huggingface/transformers');

        transformers.env.cacheDir = cacheDir;
        const modelId =
          this.configService.get<string>('rag.embeddingModel') ??
          'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

        this.logger.log(`Loading local embedding model (${modelId}, q8)...`);
        const pipe = await transformers.pipeline(
          'feature-extraction',
          modelId,
          {
            dtype: 'q8',
          },
        );

        this.logger.log(`Loaded local embedding model (${modelId}).`);
        return pipe as unknown as FeatureExtractor;
      } catch (error: unknown) {
        this.modelUnavailable = true;
        this.logger.warn(
          `Could not initialize local embedding model; falling back cleanly to multilingual lexical hash vectors (${error instanceof Error ? error.message : String(error)}).`,
        );
        return null;
      }
    })();

    return this.extractorPromise;
  }
}

export function embedLexicalHashVector(text: string, dim = 256): number[] {
  const vec = Array.from({ length: dim }, () => 0);
  const normalized = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (normalized === '') {
    return vec;
  }

  const words = normalized.split(' ').filter((w) => w.length >= 2);

  for (const word of words) {
    addHashedFeature(vec, `w:${word}`, 1.4);

    if (word.length >= 4) {
      for (let i = 0; i <= word.length - 3; i += 1) {
        addHashedFeature(vec, `g:${word.slice(i, i + 3)}`, 0.6);
      }
    }
  }

  return l2Normalize(vec);
}

function addHashedFeature(
  vec: number[],
  feature: string,
  weight: number,
): void {
  let hash = 2166136261;

  for (let i = 0; i < feature.length; i += 1) {
    hash ^= feature.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const index = Math.abs(hash) % vec.length;
  const sign = (hash & 1) === 0 ? 1 : -1;

  vec[index] = (vec[index] ?? 0) + sign * weight;
}
