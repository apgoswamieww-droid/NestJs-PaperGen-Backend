import { registerAs } from '@nestjs/config';
import {
  type CookieSameSite,
  type NodeEnv,
  splitOrigins,
} from './env.validation.js';

export const appConfig = registerAs('app', () => ({
  nodeEnv: (process.env['NODE_ENV'] ?? 'development') as NodeEnv,
  isProduction: process.env['NODE_ENV'] === 'production',
  port: Number(process.env['PORT'] ?? 3000),
  apiPrefix: process.env['API_PREFIX'] ?? 'api',
  corsOrigins: splitOrigins(process.env['CORS_ORIGINS']),
  trustProxy: process.env['TRUST_PROXY'] === 'true',
  throttleTtlSeconds: Number(process.env['THROTTLE_TTL_SECONDS'] ?? 60),
  throttleLimit: Number(process.env['THROTTLE_LIMIT'] ?? 10),
}));

export const databaseConfig = registerAs('database', () => ({
  uri: process.env['MONGODB_URI'] as string,
}));

export const authConfig = registerAs('auth', () => ({
  appAccessSecret: process.env['JWT_APP_ACCESS_SECRET'] as string,
  adminAccessSecret: process.env['JWT_ADMIN_ACCESS_SECRET'] as string,
  accessTtl: process.env['JWT_ACCESS_TTL'] ?? '15m',
  refreshTtlHours: Number(process.env['REFRESH_TTL_HOURS'] ?? 12),
  refreshTtlRememberDays: Number(
    process.env['REFRESH_TTL_REMEMBER_DAYS'] ?? 30,
  ),
  cookieDomain: process.env['COOKIE_DOMAIN'] ?? undefined,
  cookieSameSite: (
    process.env['COOKIE_SAMESITE'] ?? 'lax'
  ).toLowerCase() as CookieSameSite,
  lockoutAttempts: Number(process.env['AUTH_LOCKOUT_ATTEMPTS'] ?? 5),
  lockoutMinutes: Number(process.env['AUTH_LOCKOUT_MINUTES'] ?? 15),
  passwordMaxAgeDays: Number(process.env['PASSWORD_MAX_AGE_DAYS'] ?? 90),
}));

export const mailConfig = registerAs('mail', () => ({
  host: process.env['SMTP_HOST'] ?? 'smtp.gmail.com',
  port: Number(process.env['SMTP_PORT'] ?? 465),
  secure: (process.env['SMTP_SECURE'] ?? 'true') === 'true',
  user: process.env['SMTP_USER'] ?? '',
  pass: process.env['SMTP_PASS'] ?? '',
  from: process.env['MAIL_FROM'] ?? '',
  appUrl: (process.env['APP_URL'] ?? 'http://localhost:4200').replace(
    /\/+$/,
    '',
  ),
  resetTtlMinutes: Number(process.env['PASSWORD_RESET_TTL_MINUTES'] ?? 30),
  inviteTtlHours: Number(process.env['INVITE_TTL_HOURS'] ?? 72),
}));

export const translationConfig = registerAs('translation', () => ({
  provider: (process.env['TRANSLATION_PROVIDER'] ?? 'free_llm_router').trim(),
  baseUrl: (
    process.env['LLM_ROUTER_BASE_URL'] ?? 'http://localhost:3001/v1'
  ).replace(/\/+$/, ''),
  apiKey: (process.env['LLM_ROUTER_API_KEY'] ?? '').trim(),
  model: (process.env['LLM_ROUTER_MODEL'] ?? 'auto').trim() || 'auto',
  timeoutMs: Number(process.env['LLM_ROUTER_TIMEOUT_MS'] ?? 45_000),
  generationTimeoutMs: Number(
    process.env['LLM_ROUTER_GENERATION_TIMEOUT_MS'] ?? 90_000,
  ),
}));

export const storageConfig = registerAs('storage', () => ({
  driver: (process.env['STORAGE_DRIVER'] ?? 'local').trim() as 'local' | 's3',
  localDir: (process.env['STORAGE_LOCAL_DIR'] ?? 'uploads/textbooks').trim(),
  maxFileMb: Number(process.env['STORAGE_MAX_FILE_MB'] ?? 300),
  encryptionSecret:
    (process.env['STORAGE_ENCRYPTION_KEY'] ?? '').trim() ||
    (process.env['JWT_APP_ACCESS_SECRET'] ?? ''),
  s3Endpoint: (process.env['S3_ENDPOINT'] ?? '').trim(),
  s3Region: (process.env['S3_REGION'] ?? 'auto').trim() || 'auto',
  s3Bucket: (process.env['S3_BUCKET'] ?? '').trim(),
  s3AccessKeyId: (process.env['S3_ACCESS_KEY_ID'] ?? '').trim(),
  s3SecretAccessKey: (process.env['S3_SECRET_ACCESS_KEY'] ?? '').trim(),
  s3ForcePathStyle: (process.env['S3_FORCE_PATH_STYLE'] ?? 'true') !== 'false',
}));

export const ragConfig = registerAs('rag', () => ({
  embeddingProvider: (
    process.env['RAG_EMBEDDING_PROVIDER'] ??
    (process.env['NODE_ENV'] === 'test' ? 'lexical_only' : 'auto')
  ).trim(),
  embeddingModel: (
    process.env['RAG_EMBEDDING_MODEL'] ??
    'Xenova/paraphrase-multilingual-MiniLM-L12-v2'
  ).trim(),
  ocrMaxPages: Number(process.env['RAG_OCR_MAX_PAGES'] ?? 300),
  chunkTargetChars: Number(process.env['RAG_CHUNK_TARGET_CHARS'] ?? 1800),
  chunkOverlapChars: Number(process.env['RAG_CHUNK_OVERLAP_CHARS'] ?? 240),
}));

export const autoMcqConfig = registerAs('autoMcq', () => ({
  enabled:
    process.env['NODE_ENV'] !== 'test' &&
    (process.env['AUTO_MCQ_SCHEDULER_ENABLED'] ?? 'true') !== 'false',
  pollMs: Number(process.env['AUTO_MCQ_POLL_MS'] ?? 300_000),
}));

export type AppConfig = ReturnType<typeof appConfig>;
export type DatabaseConfig = ReturnType<typeof databaseConfig>;
export type AuthConfig = ReturnType<typeof authConfig>;
export type MailConfig = ReturnType<typeof mailConfig>;
export type TranslationConfig = ReturnType<typeof translationConfig>;
export type StorageConfig = ReturnType<typeof storageConfig>;
export type RagConfig = ReturnType<typeof ragConfig>;
export type AutoMcqEnvConfig = ReturnType<typeof autoMcqConfig>;
