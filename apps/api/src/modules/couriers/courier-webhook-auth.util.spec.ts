import { describe, expect, it } from 'vitest';
import { verifyCourierWebhookAuth } from './courier-webhook-auth.util';

describe('verifyCourierWebhookAuth', () => {
  it('fails closed when no expected secrets are configured', () => {
    const res = verifyCourierWebhookAuth({
      headers: { authorization: 'Bearer anything' },
      expectedSecrets: [undefined, null, ''],
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('not configured');
  });

  it('rejects requests with missing authentication headers', () => {
    const res = verifyCourierWebhookAuth({
      headers: { 'content-type': 'application/json' },
      expectedSecrets: ['super-secret-token'],
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('Missing');
  });

  it('accepts matching Authorization Bearer token', () => {
    const res = verifyCourierWebhookAuth({
      headers: { Authorization: 'Bearer whsec_steadfast_123' },
      expectedSecrets: ['whsec_steadfast_123'],
    });
    expect(res.valid).toBe(true);
  });

  it('accepts matching provider signature headers (Pathao / RedX / X-Webhook-Secret)', () => {
    expect(
      verifyCourierWebhookAuth({
        headers: { 'x-pathao-signature': 'pathao_sig_xyz' },
        expectedSecrets: ['other_secret', 'pathao_sig_xyz'],
      }).valid,
    ).toBe(true);

    expect(
      verifyCourierWebhookAuth({
        headers: { 'x-webhook-secret': 'wh_custom_999' },
        expectedSecrets: ['wh_custom_999'],
      }).valid,
    ).toBe(true);
  });

  it('rejects forged or mismatched tokens safely', () => {
    const res = verifyCourierWebhookAuth({
      headers: { authorization: 'Bearer wrong-token' },
      expectedSecrets: ['real-secret-token-very-long'],
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('Invalid');
  });
});
