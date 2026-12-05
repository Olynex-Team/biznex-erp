import { describe, expect, it } from 'vitest';
import {
  signBkashPayload,
  signSslCommerzPayload,
  signStripeWebhookHeader,
  verifyBkashWebhookSignature,
  verifySslCommerzIpnSignature,
  verifyStripeWebhookSignature,
} from './billing-webhook.util';

describe('SaaS Billing Webhook Cryptographic Verifiers (Stripe, SSLCommerz, bKash)', () => {
  it('verifies valid Stripe-Signature HMAC-SHA256 and rejects tampered or stale webhooks', () => {
    const secret = 'whsec_test_biznex_1234567890';
    const rawBody = JSON.stringify({
      id: 'evt_123',
      type: 'checkout.session.completed',
      data: { object: { metadata: { invoiceNumber: 'INV-SAAS-20261205-ABC123' } } },
    });
    const nowSec = 1_765_000_000;
    const header = signStripeWebhookHeader(rawBody, secret, nowSec);

    expect(
      verifyStripeWebhookSignature({
        rawBody,
        signatureHeader: header,
        secret,
        nowSeconds: nowSec + 30,
      }).valid,
    ).toBe(true);

    // Tampered body must fail
    expect(
      verifyStripeWebhookSignature({
        rawBody: rawBody.replace('ABC123', 'HACKED'),
        signatureHeader: header,
        secret,
        nowSeconds: nowSec + 30,
      }).valid,
    ).toBe(false);

    // Stale replay (> 300s) must fail
    expect(
      verifyStripeWebhookSignature({
        rawBody,
        signatureHeader: header,
        secret,
        nowSeconds: nowSec + 600,
      }).valid,
    ).toBe(false);
  });

  it('verifies official SSLCommerz MD5 verify_sign IPN signature and rejects tampered tran_id', () => {
    const storePasswd = 'biznex_ssl_store_pass_99';
    const basePayload = {
      tran_id: 'INV-SAAS-20261205-SSL001',
      val_id: '240912154032001',
      amount: '4900.00',
      currency: 'BDT',
      status: 'VALID',
    };
    const sig = signSslCommerzPayload(basePayload, storePasswd);
    const signedPayload = { ...basePayload, ...sig };

    expect(
      verifySslCommerzIpnSignature({ payload: signedPayload, storePasswd }).valid,
    ).toBe(true);

    expect(
      verifySslCommerzIpnSignature({
        payload: { ...signedPayload, amount: '1.00' },
        storePasswd,
      }).valid,
    ).toBe(false);
  });

  it('verifies bKash Merchant X-Bkash-Signature HMAC-SHA256 and rejects forged signatures', () => {
    const secret = 'bkash_webhook_secret_key_xyz';
    const rawBody = JSON.stringify({
      merchantInvoiceNumber: 'INV-SAAS-20261205-BKS001',
      trxID: 'BKS92837465',
      transactionStatus: 'Completed',
    });
    const header = signBkashPayload(rawBody, secret);

    expect(
      verifyBkashWebhookSignature({ rawBody, signatureHeader: header, secret }).valid,
    ).toBe(true);

    // Also supports bare hex without sha256= prefix
    expect(
      verifyBkashWebhookSignature({
        rawBody,
        signatureHeader: header.replace('sha256=', ''),
        secret,
      }).valid,
    ).toBe(true);

    expect(
      verifyBkashWebhookSignature({
        rawBody,
        signatureHeader: 'sha256=deadbeef',
        secret,
      }).valid,
    ).toBe(false);
  });
});
