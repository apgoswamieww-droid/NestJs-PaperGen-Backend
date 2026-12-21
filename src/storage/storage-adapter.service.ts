import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, normalize, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { Types, type Model } from 'mongoose';
import { Tenant, type TenantStorageConfig } from '../schemas/tenant.schema.js';
import { decryptStorageSecret, encryptStorageSecret } from './crypto-secret.js';
import type {
  ResolvedS3Credentials,
  S3ProviderPreset,
  StorageConnectionTestResult,
  StorageReadResult,
  StoredFileDescriptor,
  TenantStorageSettingsView,
} from './storage.types.js';

@Injectable()
export class StorageAdapterService {
  constructor(
    @InjectModel(Tenant.name)
    private readonly tenantModel: Model<Tenant>,
    private readonly configService: ConfigService,
  ) {}

  async putObject(
    tenantId: Types.ObjectId | null,
    relativeKey: string,
    buffer: Buffer,
    contentType = 'application/pdf',
  ): Promise<StoredFileDescriptor> {
    const cleanKey = sanitizeStorageKey(relativeKey);
    const s3 = await this.resolveS3ForTenant(tenantId);

    if (s3) {
      const objectKey = joinPrefix(s3.prefix, cleanKey);
      const client = createS3Client(s3);

      await client.send(
        new PutObjectCommand({
          Bucket: s3.bucket,
          Key: objectKey,
          Body: buffer,
          ContentType: contentType,
        }),
      );

      return {
        driver: 's3',
        bucket: s3.bucket,
        key: objectKey,
      };
    }

    const absPath = this.localPathFor(cleanKey);

    await mkdir(dirname(absPath), { recursive: true });
    await writeFile(absPath, buffer);

    return {
      driver: 'local',
      bucket: '',
      key: cleanKey,
    };
  }

  async readObject(
    stored: StoredFileDescriptor,
    tenantId: Types.ObjectId | null,
  ): Promise<StorageReadResult> {
    if (stored.driver === 's3') {
      const s3 = await this.resolveS3ForTenant(tenantId, stored.bucket);

      if (!s3) {
        throw new NotFoundException(
          'S3 storage credentials for this file are no longer configured.',
        );
      }

      const client = createS3Client(s3);
      const command = new GetObjectCommand({
        Bucket: stored.bucket || s3.bucket,
        Key: stored.key,
      });

      const [response, presignedUrl] = await Promise.all([
        client.send(command),
        getSignedUrl(client, command, { expiresIn: 300 }).catch(() => null),
      ]);
      const buffer = await streamToBuffer(response.Body);

      return {
        driver: 's3',
        buffer,
        presignedUrl,
      };
    }

    const absPath = this.localPathFor(stored.key);

    try {
      const buffer = await readFile(absPath);

      return {
        driver: 'local',
        buffer,
        presignedUrl: null,
      };
    } catch {
      throw new NotFoundException('Stored PDF file was not found on disk.');
    }
  }

  async readByRelativeKey(
    tenantId: Types.ObjectId | null,
    relativeKey: string,
  ): Promise<StorageReadResult> {
    const cleanKey = sanitizeStorageKey(relativeKey);
    const s3 = await this.resolveS3ForTenant(tenantId);

    if (s3) {
      return this.readObject(
        {
          driver: 's3',
          bucket: s3.bucket,
          key: joinPrefix(s3.prefix, cleanKey),
        },
        tenantId,
      );
    }

    return this.readObject(
      {
        driver: 'local',
        bucket: '',
        key: cleanKey,
      },
      tenantId,
    );
  }

  async getSignedDownloadUrl(
    stored: StoredFileDescriptor,
    tenantId: Types.ObjectId | null,
  ): Promise<string | null> {
    if (stored.driver !== 's3') {
      return null;
    }

    const s3 = await this.resolveS3ForTenant(tenantId, stored.bucket);

    if (!s3) {
      return null;
    }

    const client = createS3Client(s3);
    const command = new GetObjectCommand({
      Bucket: stored.bucket || s3.bucket,
      Key: stored.key,
    });

    return getSignedUrl(client, command, { expiresIn: 300 });
  }

  async deleteObject(
    stored: StoredFileDescriptor,
    tenantId: Types.ObjectId | null,
  ): Promise<void> {
    if (stored.driver === 's3') {
      const s3 = await this.resolveS3ForTenant(tenantId, stored.bucket);

      if (!s3) {
        return;
      }

      const client = createS3Client(s3);

      await client
        .send(
          new DeleteObjectCommand({
            Bucket: stored.bucket || s3.bucket,
            Key: stored.key,
          }),
        )
        .catch(() => undefined);
      return;
    }

    const absPath = this.localPathFor(stored.key);

    await unlink(absPath).catch(() => undefined);
  }

  async testConnection(
    input: ResolvedS3Credentials,
  ): Promise<StorageConnectionTestResult> {
    if (
      !input.endpoint ||
      !input.bucket ||
      !input.accessKeyId ||
      !input.secretAccessKey
    ) {
      throw new BadRequestException(
        'Endpoint, bucket, access key ID, and secret access key are required.',
      );
    }

    const resolvedCreds: ResolvedS3Credentials = {
      ...input,
      endpoint: normalizeEndpointUrl(input.endpoint),
      region: resolveRegionForEndpoint(input.endpoint, input.region),
    };
    const client = createS3Client(resolvedCreds);

    try {
      await client.send(
        new ListObjectsV2Command({
          Bucket: resolvedCreds.bucket,
          MaxKeys: 1,
        }),
      );

      return {
        ok: true,
        message: `Connected to bucket "${resolvedCreds.bucket}" (${resolvedCreds.region}) successfully.`,
        bucket: resolvedCreds.bucket,
        endpoint: resolvedCreds.endpoint,
      };
    } catch (error: unknown) {
      const reason = formatS3Error(error);

      return {
        ok: false,
        message: `Connection failed: ${reason}`,
        bucket: resolvedCreds.bucket,
        endpoint: resolvedCreds.endpoint,
      };
    }
  }

  async getTenantStorageView(
    tenantId: Types.ObjectId,
  ): Promise<TenantStorageSettingsView> {
    const tenant = await this.tenantModel
      .findById(tenantId)
      .select('+storageConfig.secretAccessKeyEncrypted')
      .exec();

    if (!tenant) {
      throw new NotFoundException('School not found.');
    }

    const cfg = tenant.storageConfig;

    if (!cfg || cfg.provider !== 's3_custom') {
      return {
        provider: 'platform_default',
        s3ProviderLabel: cfg?.s3ProviderLabel ?? 'backblaze_b2',
        endpoint: '',
        region: 'auto',
        bucket: '',
        accessKeyIdMasked: '',
        hasSecretKey: false,
        prefix: `tenants/${tenantId.toString()}`,
        forcePathStyle: true,
        updatedAt: cfg?.updatedAt ? cfg.updatedAt.toISOString() : null,
      };
    }

    return {
      provider: cfg.provider,
      s3ProviderLabel: cfg.s3ProviderLabel,
      endpoint: cfg.endpoint,
      region: cfg.region,
      bucket: cfg.bucket,
      accessKeyIdMasked: maskAccessKey(cfg.accessKeyId),
      hasSecretKey: Boolean(cfg.secretAccessKeyEncrypted),
      prefix: cfg.prefix,
      forcePathStyle: cfg.forcePathStyle,
      updatedAt: cfg.updatedAt ? cfg.updatedAt.toISOString() : null,
    };
  }

  async updateTenantStorageConfig(
    tenantId: Types.ObjectId,
    input: {
      provider: 'platform_default' | 's3_custom';
      s3ProviderLabel?: S3ProviderPreset;
      endpoint?: string;
      region?: string;
      bucket?: string;
      accessKeyId?: string;
      secretAccessKey?: string;
      prefix?: string;
      forcePathStyle?: boolean;
    },
  ): Promise<TenantStorageSettingsView> {
    const tenant = await this.tenantModel
      .findById(tenantId)
      .select('+storageConfig.secretAccessKeyEncrypted')
      .exec();

    if (!tenant) {
      throw new NotFoundException('School not found.');
    }

    if (input.provider === 'platform_default') {
      tenant.storageConfig = {
        provider: 'platform_default',
        s3ProviderLabel: input.s3ProviderLabel ?? 'backblaze_b2',
        endpoint: '',
        region: 'auto',
        bucket: '',
        accessKeyId: '',
        secretAccessKeyEncrypted: '',
        prefix: `tenants/${tenantId.toString()}`,
        forcePathStyle: true,
        updatedAt: new Date(),
      };
      await tenant.save();
      return this.getTenantStorageView(tenantId);
    }

    const secretMaterial = this.encryptionSecret();
    const existingEncrypted =
      tenant.storageConfig?.secretAccessKeyEncrypted ?? '';
    const secretAccessKey =
      input.secretAccessKey?.trim() !== '' &&
      input.secretAccessKey !== undefined
        ? encryptStorageSecret(input.secretAccessKey.trim(), secretMaterial)
        : existingEncrypted;

    const endpoint = normalizeEndpointUrl(
      input.endpoint?.trim() || tenant.storageConfig?.endpoint || '',
    );
    const region = resolveRegionForEndpoint(
      endpoint,
      input.region?.trim() || tenant.storageConfig?.region || 'auto',
    );
    const bucket = (
      input.bucket?.trim() ||
      tenant.storageConfig?.bucket ||
      ''
    ).trim();
    const accessKeyId = (
      input.accessKeyId?.trim() ||
      tenant.storageConfig?.accessKeyId ||
      ''
    ).trim();

    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      throw new BadRequestException(
        'Endpoint, bucket, access key ID, and secret access key are required for custom S3 storage.',
      );
    }

    const updated: TenantStorageConfig = {
      provider: 's3_custom',
      s3ProviderLabel:
        input.s3ProviderLabel ??
        tenant.storageConfig?.s3ProviderLabel ??
        'backblaze_b2',
      endpoint,
      region,
      bucket,
      accessKeyId,
      secretAccessKeyEncrypted: secretAccessKey,
      prefix: (
        input.prefix ??
        tenant.storageConfig?.prefix ??
        `tenants/${tenantId.toString()}`
      ).trim(),
      forcePathStyle: input.forcePathStyle ?? true,
      updatedAt: new Date(),
    };

    tenant.storageConfig = updated;
    await tenant.save();

    return this.getTenantStorageView(tenantId);
  }

  async resolveTenantRawCredentials(
    tenantId: Types.ObjectId,
    override?: {
      endpoint?: string;
      region?: string;
      bucket?: string;
      accessKeyId?: string;
      secretAccessKey?: string;
      prefix?: string;
      forcePathStyle?: boolean;
    },
  ): Promise<ResolvedS3Credentials> {
    const tenant = await this.tenantModel
      .findById(tenantId)
      .select('+storageConfig.secretAccessKeyEncrypted')
      .exec();

    if (!tenant) {
      throw new NotFoundException('School not found.');
    }

    const existing = tenant.storageConfig;
    const decryptedExisting = existing?.secretAccessKeyEncrypted
      ? decryptStorageSecret(
          existing.secretAccessKeyEncrypted,
          this.encryptionSecret(),
        )
      : '';

    const endpoint = normalizeEndpointUrl(
      override?.endpoint?.trim() || existing?.endpoint || '',
    );

    return {
      endpoint,
      region: resolveRegionForEndpoint(
        endpoint,
        override?.region?.trim() || existing?.region || 'auto',
      ),
      bucket: override?.bucket?.trim() || (existing?.bucket ?? '').trim(),
      accessKeyId:
        override?.accessKeyId?.trim() || (existing?.accessKeyId ?? '').trim(),
      secretAccessKey: override?.secretAccessKey?.trim() || decryptedExisting,
      forcePathStyle:
        override?.forcePathStyle ?? existing?.forcePathStyle ?? true,
      prefix: override?.prefix?.trim() || (existing?.prefix ?? '').trim(),
    };
  }

  private async resolveS3ForTenant(
    tenantId: Types.ObjectId | null,
    expectedBucket?: string,
  ): Promise<ResolvedS3Credentials | null> {
    if (tenantId) {
      const tenant = await this.tenantModel
        .findById(tenantId)
        .select('+storageConfig.secretAccessKeyEncrypted')
        .exec();
      const custom = tenant?.storageConfig;

      if (
        custom &&
        custom.provider === 's3_custom' &&
        custom.endpoint !== '' &&
        custom.bucket !== '' &&
        custom.accessKeyId !== '' &&
        custom.secretAccessKeyEncrypted !== ''
      ) {
        if (!expectedBucket || expectedBucket === custom.bucket) {
          return {
            endpoint: custom.endpoint,
            region: custom.region || 'auto',
            bucket: custom.bucket,
            accessKeyId: custom.accessKeyId,
            secretAccessKey: decryptStorageSecret(
              custom.secretAccessKeyEncrypted,
              this.encryptionSecret(),
            ),
            forcePathStyle: custom.forcePathStyle,
            prefix: custom.prefix,
          };
        }
      }
    }

    const driver = this.configService.get<string>('storage.driver') ?? 'local';

    if (driver !== 's3') {
      return null;
    }

    const endpoint = this.configService.get<string>('storage.s3Endpoint') ?? '';
    const bucket = this.configService.get<string>('storage.s3Bucket') ?? '';
    const accessKeyId =
      this.configService.get<string>('storage.s3AccessKeyId') ?? '';
    const secretAccessKey =
      this.configService.get<string>('storage.s3SecretAccessKey') ?? '';

    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      return null;
    }

    return {
      endpoint,
      region: this.configService.get<string>('storage.s3Region') ?? 'auto',
      bucket,
      accessKeyId,
      secretAccessKey,
      forcePathStyle:
        this.configService.get<boolean>('storage.s3ForcePathStyle') ?? true,
      prefix: tenantId ? `tenants/${tenantId.toString()}` : 'platform',
    };
  }

  private localPathFor(relativeKey: string): string {
    const baseDir = resolve(
      this.configService.get<string>('storage.localDir') ?? 'uploads/textbooks',
    );
    const cleaned = sanitizeStorageKey(relativeKey);
    const target = resolve(baseDir, cleaned);

    if (!target.startsWith(baseDir)) {
      throw new BadRequestException('Invalid storage key.');
    }

    return target;
  }

  private encryptionSecret(): string {
    return (
      this.configService.get<string>('storage.encryptionSecret') ||
      'dev-fallback-storage-encryption-secret'
    );
  }
}

export function inferBackblazeRegion(endpoint: string): string | null {
  const match = /^(?:https?:\/\/)?s3\.([a-z0-9-]+)\.backblazeb2\.com/i.exec(
    endpoint.trim(),
  );

  return match?.[1] ? match[1].toLowerCase() : null;
}

export function normalizeEndpointUrl(endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, '');

  if (trimmed !== '' && !/^https?:\/\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }

  return trimmed;
}

export function resolveRegionForEndpoint(
  endpoint: string,
  region?: string,
): string {
  const inferredB2 = inferBackblazeRegion(endpoint);

  if (inferredB2) {
    return inferredB2;
  }

  return (region ?? '').trim() || 'auto';
}

export function formatS3Error(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'Bucket verification failed';
  }

  const s3Err = error as Error & {
    Code?: string;
    $metadata?: { httpStatusCode?: number };
    cause?: unknown;
  };
  const status = s3Err.$metadata?.httpStatusCode;
  const code = s3Err.Code || (error.name !== 'UnknownError' ? error.name : '');
  const causeMsg =
    s3Err.cause instanceof Error ? s3Err.cause.message : undefined;
  const parts = [
    code || (error.message !== 'UnknownError' ? error.message : ''),
    status ? `HTTP ${status}` : '',
    causeMsg ?? '',
  ].filter((part) => part !== '');

  if (code === 'InvalidAccessKeyId') {
    return `${parts.join(' · ')} (Backblaze B2 Master Application Key does NOT work with S3 API — go to App Keys -> Add a New Application Key, then enter its keyID and applicationKey)`;
  }

  return parts.length > 0
    ? `${parts.join(' · ')} (Check bucket name, Backblaze B2 region, endpoint URL, and key capabilities)`
    : error.message;
}

function createS3Client(creds: ResolvedS3Credentials): S3Client {
  const endpoint = normalizeEndpointUrl(creds.endpoint);
  const region = resolveRegionForEndpoint(endpoint, creds.region);

  return new S3Client({
    region,
    endpoint,
    forcePathStyle: creds.forcePathStyle,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: creds.accessKeyId,
      secretAccessKey: creds.secretAccessKey,
    },
  });
}

function sanitizeStorageKey(key: string): string {
  const normalized = normalize(key).replace(/\\/g, '/').replace(/^\/+/, '');

  if (normalized === '' || normalized.includes('..')) {
    throw new BadRequestException('Invalid storage key.');
  }

  return normalized;
}

function joinPrefix(prefix: string, key: string): string {
  const cleanPrefix = prefix.replace(/^\/+|\/+$/g, '');

  return cleanPrefix === '' ? key : `${cleanPrefix}/${key}`;
}

function maskAccessKey(value: string): string {
  if (value.length <= 6) {
    return value === '' ? '' : '***';
  }

  return `${value.slice(0, 4)}***${value.slice(-3)}`;
}

async function streamToBuffer(body: unknown): Promise<Buffer> {
  if (!body) {
    return Buffer.alloc(0);
  }

  if (body instanceof Uint8Array || Buffer.isBuffer(body)) {
    return Buffer.from(body);
  }

  const maybeTransform = body as {
    transformToByteArray?: () => Promise<Uint8Array>;
  };

  if (typeof maybeTransform.transformToByteArray === 'function') {
    const bytes = await maybeTransform.transformToByteArray();

    return Buffer.from(bytes);
  }

  const stream = body as Readable;
  const chunks: Buffer[] = [];

  for await (const chunk of stream) {
    chunks.push(
      typeof chunk === 'string'
        ? Buffer.from(chunk)
        : Buffer.from(chunk as Uint8Array),
    );
  }

  return Buffer.concat(chunks);
}
