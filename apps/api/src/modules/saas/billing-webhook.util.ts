import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

function safeHexOrStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Stripe `Stripe-Signature` header (`t=<unix>,v1=<hmac_sha256_hex>`).
 * Supports multiple `v1` signatures (key rotation) and replay tolerance (default 300s).
 */
export function verifyStripeWebhookSignature(params: {
  rawBody: string;
  signatureHeader?: string | null;
  secret?: string | null;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): { valid: boolean; reason?: string } {
  const secret = (params.secret || '').trim();
  if (!secret) {
    return { valid: false, reason: 'STRIPE_WEBHOOK_SECRET is not configured.' };
  }
  const header = (params.signatureHeader || '').trim();
  if (!header) {
    return { valid: false, reason: 'Missing Stripe-Signature header.' };
  }

  let timestampStr = '';
  const v1Sigs: string[] = [];
  for (const part of header.split(',')) {
    const [k, v] = part.trim().split('=');
    if (k === 't' && v) timestampStr = v;
    if (k === 'v1' && v) v1Sigs.push(v);
  }

  const ts = Number(timestampStr);
  if (!timestampStr || !Number.isFinite(ts) || v1Sigs.length === 0) {
    return { valid: false, reason: 'Malformed Stripe-Signature header.' };
  }

  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = params.toleranceSeconds ?? 300;
  if (Math.abs(now - ts) > tolerance) {
    return { valid: false, reason: 'Stripe webhook timestamp outside replay tolerance.' };
  }

  const expected = createHmac('sha256', secret)
    .update(`${timestampStr}.${params.rawBody}`)
    .digest('hex');

  const matched = v1Sigs.some((sig) => safeHexOrStringEqual(sig.toLowerCase(), expected.toLowerCase()));
  return matched
    ? { valid: true }
    : { valid: false, reason: 'Stripe webhook signature mismatch.' };
}

/**
 * Official SSLCommerz IPN MD5 signature verification (`verify_sign` + `verify_key`).
 */
export function verifySslCommerzIpnSignature(params: {
  payload: Record<string, unknown>;
  storePasswd?: string | null;
}): { valid: boolean; reason?: string } {
  const storePasswd = (params.storePasswd || '').trim();
  if (!storePasswd) {
    return { valid: false, reason: 'SSLCOMMERZ_STORE_PASSWD is not configured.' };
  }

  const verifySign = String(params.payload.verify_sign || '').trim().toLowerCase();
  const verifyKeyRaw = String(params.payload.verify_key || '').trim();
  if (!verifySign || !verifyKeyRaw) {
    return { valid: false, reason: 'Missing SSLCommerz verify_sign or verify_key.' };
  }

  const keys = verifyKeyRaw
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  if (keys.length === 0) {
    return { valid: false, reason: 'Empty SSLCommerz verify_key list.' };
  }

  const pairs: Record<string, string> = {
    store_passwd: createHash('md5').update(storePasswd).digest('hex'),
  };
  for (const key of keys) {
    const val = params.payload[key];
    pairs[key] = val === undefined || val === null ? '' : String(val);
  }

  const sortedKeys = Object.keys(pairs).sort();
  const hashString = sortedKeys.map((k) => `${k}=${pairs[k]}`).join('&');
  const expected = createHash('md5').update(hashString).digest('hex').toLowerCase();

  return safeHexOrStringEqual(verifySign, expected)
    ? { valid: true }
    : { valid: false, reason: 'SSLCommerz IPN verify_sign mismatch.' };
}

/**
 * Verifies bKash Merchant webhook HMAC-SHA256 signature (`X-Bkash-Signature`).
 * Accepts hex or `sha256=<hex>` format.
 */
export function verifyBkashWebhookSignature(params: {
  rawBody: string;
  signatureHeader?: string | null;
  secret?: string | null;
}): { valid: boolean; reason?: string } {
  const secret = (params.secret || '').trim();
  if (!secret) {
    return { valid: false, reason: 'BKASH_WEBHOOK_SECRET is not configured.' };
  }
  const rawSig = (params.signatureHeader || '').trim();
  if (!rawSig) {
    return { valid: false, reason: 'Missing X-Bkash-Signature header.' };
  }

  const provided = rawSig.startsWith('sha256=') ? rawSig.slice(7) : rawSig;
  const expectedHex = createHmac('sha256', secret)
    .update(params.rawBody)
    .digest('hex');

  return safeHexOrStringEqual(provided.toLowerCase(), expectedHex.toLowerCase())
    ? { valid: true }
    : { valid: false, reason: 'bKash webhook signature mismatch.' };
}

/**
 * Helper used in tests and sandbox webhook simulation.
 */
export function signStripeWebhookHeader(rawBody: string, secret: string, timestampSec?: number): string {
  const ts = timestampSec ?? Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
  return `t=${ts},v1=${sig}`;
}

export function signSslCommerzPayload(
  payload: Record<string, string>,
  storePasswd: string,
): { verify_key: string; verify_sign: string } {
  const keys = Object.keys(payload).filter((k) => k !== 'verify_key' && k !== 'verify_sign');
  const pairs: Record<string, string> = {
    store_passwd: createHash('md5').update(storePasswd).digest('hex'),
  };
  for (const k of keys) pairs[k] = payload[k] ?? '';
  const sorted = Object.keys(pairs).sort();
  const hashString = sorted.map((k) => `${k}=${pairs[k]}`).join('&');
  const verify_sign = createHash('md5').update(hashString).digest('hex');
  return { verify_key: keys.join(','), verify_sign };
}

export function signBkashPayload(rawBody: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}
