import { describe, it, expect } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { CredentialVaultService } from './credential-vault.service';

describe('CredentialVaultService (AES-256-GCM & TOTP)', () => {
  const vault = new CredentialVaultService(
    new ConfigService({
      CREDENTIAL_ENCRYPTION_KEY:
        'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
    }),
  );

  it('encrypts and decrypts courier credential payloads cleanly', () => {
    const secrets = {
      apiKey: 'steadfast-live-key-123',
      secretKey: 'steadfast-secret-456',
    };
    const blob = vault.encryptJson(secrets);
    expect(blob.ciphertext).not.toContain('steadfast');
    expect(vault.decryptJson(blob)).toEqual(secrets);
  });

  it('rejects tampered ciphertext via GCM auth tag', () => {
    const blob = vault.encryptString('sensitive-secret');
    const tampered = {
      ...blob,
      ciphertext: Buffer.from('tampered-data').toString('base64'),
    };
    expect(() => vault.decryptString(tampered)).toThrow();
  });

  it('generates prefixed API keys and deterministic SHA-256 hashes', () => {
    const generated = vault.generateApiKey('bzn_live');
    expect(generated.rawKey.startsWith('bzn_live_')).toBe(true);
    expect(vault.sha256(generated.rawKey)).toBe(generated.keyHash);
  });
});
