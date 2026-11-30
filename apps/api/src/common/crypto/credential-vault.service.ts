import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from 'node:crypto';

export interface EncryptedBlob {
  ciphertext: string;
  iv: string;
  authTag: string;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

@Injectable()
export class CredentialVaultService {
  private readonly keyBuffer: Buffer;

  constructor(configService: ConfigService) {
    const rawHex =
      configService.get<string>('CREDENTIAL_ENCRYPTION_KEY') ||
      process.env.CREDENTIAL_ENCRYPTION_KEY ||
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    if (!/^[0-9a-fA-F]{64}$/.test(rawHex)) {
      throw new Error(
        'CREDENTIAL_ENCRYPTION_KEY must be a 64-character hex string (32 bytes for AES-256-GCM).',
      );
    }
    this.keyBuffer = Buffer.from(rawHex, 'hex');
  }

  encryptJson(payload: Record<string, unknown>): EncryptedBlob {
    return this.encryptString(JSON.stringify(payload));
  }

  decryptJson<T = Record<string, unknown>>(blob: EncryptedBlob): T {
    return JSON.parse(this.decryptString(blob)) as T;
  }

  encryptString(plaintext: string): EncryptedBlob {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.keyBuffer, iv);
    const encrypted = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();
    return {
      ciphertext: encrypted.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
    };
  }

  decryptString(blob: EncryptedBlob): string {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.keyBuffer,
      Buffer.from(blob.iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(blob.authTag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(blob.ciphertext, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  generateApiKey(prefix = 'bzn_live'): {
    rawKey: string;
    keyPrefix: string;
    keyHash: string;
  } {
    const randomPart = randomBytes(24).toString('hex');
    const rawKey = `${prefix}_${randomPart}`;
    return {
      rawKey,
      keyPrefix: rawKey.slice(0, 16),
      keyHash: this.sha256(rawKey),
    };
  }

  generateWebhookSecret(): string {
    return `whsec_${randomBytes(24).toString('hex')}`;
  }

  /**
   * Generates a Base32 RFC 6238 TOTP secret (zero external OTP dependency).
   */
  generateTotpSecret(bytes = 20): string {
    const buf = randomBytes(bytes);
    let bits = 0;
    let value = 0;
    let output = '';
    for (const byte of buf) {
      value = (value << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) {
      output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return output;
  }

  /**
   * Verifies a 6-digit RFC 6238 TOTP code within +/- 1 30s time window.
   */
  verifyTotpCode(secretBase32: string, code: string, window = 1): boolean {
    if (!/^\d{6}$/.test(code)) return false;
    const key = this.decodeBase32(secretBase32);
    const currentStep = Math.floor(Date.now() / 1000 / 30);

    for (let offset = -window; offset <= window; offset++) {
      const expected = this.hotp(key, currentStep + offset);
      if (expected === code) return true;
    }
    return false;
  }

  private decodeBase32(input: string): Buffer {
    const cleaned = input.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
    let bits = 0;
    let value = 0;
    const out: number[] = [];
    for (const ch of cleaned) {
      const idx = BASE32_ALPHABET.indexOf(ch);
      if (idx === -1) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        out.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return Buffer.from(out);
  }

  private hotp(key: Buffer, counter: number): string {
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(counter));
    const digest = createHmac('sha1', key).update(buf).digest();
    const offset = digest[digest.length - 1]! & 0x0f;
    const binary =
      ((digest[offset]! & 0x7f) << 24) |
      ((digest[offset + 1]! & 0xff) << 16) |
      ((digest[offset + 2]! & 0xff) << 8) |
      (digest[offset + 3]! & 0xff);
    return String(binary % 1_000_000).padStart(6, '0');
  }
}
