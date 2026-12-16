import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function deriveKey(rawSecret: string): Buffer {
  return createHash('sha256').update(rawSecret, 'utf8').digest();
}

export function encryptStorageSecret(
  plaintext: string,
  secretMaterial: string,
): string {
  if (plaintext === '') {
    return '';
  }

  const key = deriveKey(secretMaterial);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptStorageSecret(
  payload: string,
  secretMaterial: string,
): string {
  if (payload === '') {
    return '';
  }

  const parts = payload.split('.');

  if (parts.length !== 3) {
    throw new Error('Encrypted storage secret format is invalid.');
  }

  const [ivB64, tagB64, dataB64] = parts as [string, string, string];
  const key = deriveKey(secretMaterial);
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const encrypted = Buffer.from(dataB64, 'base64url');

  const decipher = createDecipheriv(ALGORITHM, key, iv);

  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
    'utf8',
  );
}
