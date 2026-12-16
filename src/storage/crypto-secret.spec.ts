import { describe, expect, it } from 'vitest';
import { decryptStorageSecret, encryptStorageSecret } from './crypto-secret.js';

describe('crypto-secret', () => {
  it('round-trips encrypted BYOS credentials using AES-256-GCM', () => {
    const masterSecret = 'test-master-secret-at-least-32-chars-long';
    const rawKey = 'b2_secret_access_key_005abcdef123456';

    const encrypted = encryptStorageSecret(rawKey, masterSecret);

    expect(encrypted).not.toContain(rawKey);
    expect(encrypted.split('.')).toHaveLength(3);
    expect(decryptStorageSecret(encrypted, masterSecret)).toBe(rawKey);
  });

  it('rejects tampering or wrong decryption keys', () => {
    const encrypted = encryptStorageSecret('my-secret', 'key-one');

    expect(() => decryptStorageSecret(encrypted, 'key-two')).toThrow();
    expect(() => decryptStorageSecret('invalid-format', 'key-one')).toThrow();
  });
});
