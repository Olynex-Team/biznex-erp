import { createDecipheriv, createHmac } from 'node:crypto';

function getEncryptionKey(): Buffer {
  const rawHex =
    process.env.CREDENTIAL_ENCRYPTION_KEY ||
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  return Buffer.from(rawHex, 'hex');
}

export function decryptWorkerString(blob: {
  ciphertext: string;
  iv: string;
  authTag: string;
}): string {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(blob.iv, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(blob.authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(blob.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function decryptWorkerJson<T = Record<string, string>>(blob: {
  ciphertext: string;
  iv: string;
  authTag: string;
}): T {
  return JSON.parse(decryptWorkerString(blob)) as T;
}

export function signHmacSha256(secret: string, rawBody: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}
