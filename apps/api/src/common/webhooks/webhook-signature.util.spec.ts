import { describe, expect, it } from 'vitest';
import {
  signWebhookPayload,
  truncateResponseSnippet,
  verifyWebhookSignature,
} from './webhook-signature.util';

describe('webhook-signature.util', () => {
  it('generates and verifies deterministic sha256= HMAC signatures', () => {
    const body = JSON.stringify({ event: 'order.status_changed', orderNumber: 'KHM-1001' });
    const sig1 = signWebhookPayload(body, 'whsec_test_123');
    const sig2 = signWebhookPayload(body, 'whsec_test_123');
    const sigOther = signWebhookPayload(body, 'whsec_different');

    expect(sig1).toMatch(/^sha256=[a-f0-9]{64}$/);
    expect(sig1).toBe(sig2);
    expect(sig1).not.toBe(sigOther);
    expect(verifyWebhookSignature(body, sig1, 'whsec_test_123')).toBe(true);
    expect(verifyWebhookSignature(body, sig1, 'wrong_secret')).toBe(false);
    expect(verifyWebhookSignature(body, undefined, 'whsec_test_123')).toBe(false);
  });

  it('truncates long responses and normalizes empty strings', () => {
    expect(truncateResponseSnippet(null)).toBeNull();
    expect(truncateResponseSnippet('   ')).toBeNull();
    expect(truncateResponseSnippet('ok')).toBe('ok');

    const longText = 'x'.repeat(600);
    const truncated = truncateResponseSnippet(longText, 120);
    expect(truncated).toHaveLength(121);
    expect(truncated?.endsWith('…')).toBe(true);
  });
});
