import { createHash, timingSafeEqual } from 'node:crypto';

export interface CourierWebhookAuthInput {
  headers: Record<string, string | string[] | undefined>;
  expectedSecrets: Array<string | null | undefined>;
}

export interface CourierWebhookAuthResult {
  valid: boolean;
  reason?: string;
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

function normalizeHeaderValue(
  value: string | string[] | undefined,
): string | null {
  if (!value) return null;
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

function extractCandidateTokens(
  headers: Record<string, string | string[] | undefined>,
): string[] {
  const lowered = new Map<string, string>();
  for (const [key, val] of Object.entries(headers)) {
    const normalized = normalizeHeaderValue(val);
    if (normalized) {
      lowered.set(key.toLowerCase(), normalized);
    }
  }

  const tokens: string[] = [];
  const authHeader = lowered.get('authorization');
  if (authHeader) {
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
    tokens.push(bearerMatch ? bearerMatch[1]!.trim() : authHeader);
  }

  const secretHeaderNames = [
    'x-webhook-secret',
    'x-pathao-signature',
    'x-redx-signature',
    'x-steadfast-token',
    'api-key',
    'secret-key',
  ];
  for (const name of secretHeaderNames) {
    const v = lowered.get(name);
    if (v) tokens.push(v);
  }

  return tokens;
}

/**
 * Timing-safe fail-closed authentication for courier webhooks (Steadfast, Pathao, RedX).
 * Rejects requests if no webhook secret is configured or if no provided header matches.
 */
export function verifyCourierWebhookAuth(
  input: CourierWebhookAuthInput,
): CourierWebhookAuthResult {
  const validSecrets = input.expectedSecrets
    .map((s) => s?.trim())
    .filter((s): s is string => Boolean(s));

  if (validSecrets.length === 0) {
    return {
      valid: false,
      reason:
        'Courier webhook secret is not configured for this business. Configure webhookSecret in Courier Vault or COURIER_WEBHOOK_SECRET.',
    };
  }

  const presentedTokens = extractCandidateTokens(input.headers);
  if (presentedTokens.length === 0) {
    return {
      valid: false,
      reason:
        'Missing courier webhook authentication header (Authorization Bearer or X-Webhook-Secret / provider signature).',
    };
  }

  for (const token of presentedTokens) {
    for (const secret of validSecrets) {
      if (safeEqual(token, secret)) {
        return { valid: true };
      }
    }
  }

  return {
    valid: false,
    reason: 'Invalid courier webhook secret or signature.',
  };
}
