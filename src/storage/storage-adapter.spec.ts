import type { ConfigService } from '@nestjs/config';
import type { Model } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tenant } from '../schemas/tenant.schema.js';
import {
  StorageAdapterService,
  inferBackblazeRegion,
  normalizeEndpointUrl,
  resolveRegionForEndpoint,
} from './storage-adapter.service.js';

const { s3SendMock, s3CtorConfigs } = vi.hoisted(() => ({
  s3SendMock: vi.fn(),
  s3CtorConfigs: [] as Record<string, unknown>[],
}));

vi.mock('@aws-sdk/client-s3', () => {
  class MockS3Client {
    constructor(config: Record<string, unknown>) {
      s3CtorConfigs.push(config);
    }
    send = s3SendMock;
  }

  class MockListObjectsV2Command {
    readonly input: Record<string, unknown>;
    constructor(input: Record<string, unknown>) {
      this.input = input;
    }
  }

  class MockPutObjectCommand {
    readonly input: Record<string, unknown>;
    constructor(input: Record<string, unknown>) {
      this.input = input;
    }
  }

  class MockGetObjectCommand {
    readonly input: Record<string, unknown>;
    constructor(input: Record<string, unknown>) {
      this.input = input;
    }
  }

  class MockDeleteObjectCommand {
    readonly input: Record<string, unknown>;
    constructor(input: Record<string, unknown>) {
      this.input = input;
    }
  }

  return {
    S3Client: MockS3Client,
    ListObjectsV2Command: MockListObjectsV2Command,
    PutObjectCommand: MockPutObjectCommand,
    GetObjectCommand: MockGetObjectCommand,
    DeleteObjectCommand: MockDeleteObjectCommand,
  };
});

describe('StorageAdapterService Backblaze B2 & S3 compatibility', () => {
  const tenantModel = {} as Model<Tenant>;
  const configService = {
    get: () => undefined,
  } as unknown as ConfigService;

  beforeEach(() => {
    s3SendMock.mockReset();
    s3CtorConfigs.length = 0;
  });

  it('infers Backblaze B2 region from endpoint and normalizes scheme/trailing slashes', () => {
    expect(
      normalizeEndpointUrl('https://s3.us-east-005.backblazeb2.com/'),
    ).toBe('https://s3.us-east-005.backblazeb2.com');
    expect(normalizeEndpointUrl('s3.us-east-005.backblazeb2.com/')).toBe(
      'https://s3.us-east-005.backblazeb2.com',
    );
    expect(inferBackblazeRegion('s3.us-east-005.backblazeb2.com')).toBe(
      'us-east-005',
    );
    expect(
      resolveRegionForEndpoint(
        'https://s3.us-east-005.backblazeb2.com/',
        'auto',
      ),
    ).toBe('us-east-005');
    expect(
      resolveRegionForEndpoint('https://r2.cloudflarestorage.com', ''),
    ).toBe('auto');
  });

  it('configures S3Client with B2 checksum suppression and ListObjectsV2 check', async () => {
    s3SendMock.mockResolvedValueOnce({ Contents: [] });

    const service = new StorageAdapterService(tenantModel, configService);
    const res = await service.testConnection({
      endpoint: 'https://s3.us-east-005.backblazeb2.com/',
      region: 'auto',
      bucket: 'vdvs-paper-gen',
      accessKeyId: '005testkeyid',
      secretAccessKey: 'K005testsecret',
      forcePathStyle: true,
      prefix: '',
    });

    expect(res).toEqual({
      ok: true,
      message:
        'Connected to bucket "vdvs-paper-gen" (us-east-005) successfully.',
      bucket: 'vdvs-paper-gen',
      endpoint: 'https://s3.us-east-005.backblazeb2.com',
    });

    expect(s3CtorConfigs).toHaveLength(1);
    expect(s3CtorConfigs[0]).toMatchObject({
      region: 'us-east-005',
      endpoint: 'https://s3.us-east-005.backblazeb2.com',
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });

    expect(s3SendMock).toHaveBeenCalledTimes(1);
    const sentCommand = s3SendMock.mock.calls[0]?.[0] as {
      input?: Record<string, unknown>;
    };
    expect(sentCommand.input).toEqual({
      Bucket: 'vdvs-paper-gen',
      MaxKeys: 1,
    });
  });

  it('surfaces real S3 XML code, HTTP status, and cause instead of UnknownError', async () => {
    const s3Error = Object.assign(new Error('UnknownError'), {
      name: 'UnknownError',
      Code: 'SignatureDoesNotMatch',
      $metadata: { httpStatusCode: 403 },
      cause: new Error('Request signature mismatch'),
    });
    s3SendMock.mockRejectedValueOnce(s3Error);

    const service = new StorageAdapterService(tenantModel, configService);

    const res = await service.testConnection({
      endpoint: 'https://s3.us-east-005.backblazeb2.com',
      region: 'us-east-005',
      bucket: 'vdvs-paper-gen',
      accessKeyId: '005testkeyid',
      secretAccessKey: 'bad-secret',
      forcePathStyle: true,
      prefix: '',
    });

    expect(res.ok).toBe(false);
    expect(res.bucket).toBe('vdvs-paper-gen');
    expect(res.endpoint).toBe('https://s3.us-east-005.backblazeb2.com');
    expect(res.message).toContain('SignatureDoesNotMatch');
    expect(res.message).toContain('HTTP 403');
    expect(res.message).toContain('Request signature mismatch');

    s3SendMock.mockRejectedValueOnce(
      Object.assign(new Error('InvalidAccessKeyId'), {
        name: 'InvalidAccessKeyId',
        Code: 'InvalidAccessKeyId',
        $metadata: { httpStatusCode: 403 },
      }),
    );

    const masterKeyRes = await service.testConnection({
      endpoint: 'https://s3.us-east-005.backblazeb2.com',
      region: 'us-east-005',
      bucket: 'vdvs-paper-gen',
      accessKeyId: 'b8c87a845ab0',
      secretAccessKey: 'master-key',
      forcePathStyle: true,
      prefix: '',
    });

    expect(masterKeyRes.ok).toBe(false);
    expect(masterKeyRes.message).toContain('Master Application Key');
  });
});
