export type StorageDriverKind = 'local' | 's3';
export type TenantStorageMode = 'platform_default' | 's3_custom';
export type S3ProviderPreset = 'backblaze_b2' | 'cloudflare_r2' | 's3_other';

export interface ResolvedS3Credentials {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  prefix: string;
}

export interface StoredFileDescriptor {
  driver: StorageDriverKind;
  bucket: string;
  key: string;
}

export interface StorageReadResult {
  driver: StorageDriverKind;
  buffer: Buffer;
  presignedUrl: string | null;
}

export interface TenantStorageSettingsView {
  provider: TenantStorageMode;
  s3ProviderLabel: S3ProviderPreset;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyIdMasked: string;
  hasSecretKey: boolean;
  prefix: string;
  forcePathStyle: boolean;
  updatedAt: string | null;
}

export interface StorageConnectionTestResult {
  ok: boolean;
  message: string;
  bucket: string;
  endpoint: string;
}
