export const REDACT_PLACEHOLDER = '[REDACTED]';

const SENSITIVE_KEY_TOKENS = [
  'password',
  'passwd',
  'secret',
  'token',
  'authorization',
  'cookie',
  'apikey',
  'api_key',
  'api-key',
  'x-biznex-api-key',
  'secret-key',
  'secretkey',
  'api-access-token',
  'totp',
  'credential',
  'privatekey',
  'private_key',
  'encryptionkey',
  'encryption_key',
  'signature',
  'x-biznex-signature',
  'creditcard',
  'cvv',
];

/**
 * Returns true if the property/header/query key likely holds credentials, tokens, or secrets.
 */
export function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().trim();
  if (!normalized) return false;
  return SENSITIVE_KEY_TOKENS.some((token) => normalized.includes(token));
}

/**
 * Strips CR/LF/tabs to neutralize log-injection and caps single-line length.
 */
export function sanitizeSingleLine(value: string, maxLen = 240): string {
  const cleaned = value.replace(/[\r\n\t]+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLen - 1))}…`;
}

function redactQueryString(query: string): string {
  if (!query) return '';
  return query
    .split('&')
    .map((part) => {
      if (!part) return part;
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) return part;
      const rawKey = part.slice(0, eqIdx);
      let decodedKey = rawKey;
      try {
        decodedKey = decodeURIComponent(rawKey);
      } catch {
        // Keep rawKey if malformed percent-encoding
      }
      if (isSensitiveKey(decodedKey)) {
        return `${rawKey}=${REDACT_PLACEHOLDER}`;
      }
      return part;
    })
    .join('&');
}

/**
 * Sanitizes relative or absolute URLs by redacting sensitive query params,
 * masking basic-auth credentials, and stripping control characters.
 */
export function sanitizeUrl(rawUrl: string): string {
  const cleaned = rawUrl.replace(/[\r\n\t]+/g, '');
  if (!cleaned) return '';

  // Mask embedded URL credentials like https://user:pass@host/path
  const authMasked = cleaned.replace(
    /^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/@]+)@/i,
    `$1${REDACT_PLACEHOLDER}@`,
  );

  const hashIdx = authMasked.indexOf('#');
  const withoutHash = hashIdx >= 0 ? authMasked.slice(0, hashIdx) : authMasked;
  const hashSuffix = hashIdx >= 0 ? authMasked.slice(hashIdx) : '';

  const qIdx = withoutHash.indexOf('?');
  if (qIdx === -1) {
    return `${withoutHash}${hashSuffix}`;
  }

  const base = withoutHash.slice(0, qIdx);
  const query = withoutHash.slice(qIdx + 1);
  return `${base}?${redactQueryString(query)}${hashSuffix}`;
}

/**
 * Extracts structured, safe error fields from unknown thrown values.
 */
export function serializeError(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    const out: Record<string, unknown> = {
      name: err.name,
      message: sanitizeSingleLine(err.message || err.name, 500),
    };
    const record = err as unknown as Record<string, unknown>;
    if (record.code !== undefined) out.code = record.code;
    if (record.status !== undefined) out.status = record.status;
    if (record.statusCode !== undefined) out.statusCode = record.statusCode;
    if (err.stack) out.stack = err.stack;
    return out;
  }

  if (typeof err === 'object' && err !== null) {
    return { message: safeJsonStringify(err) };
  }

  return { message: sanitizeSingleLine(String(err), 500) };
}

/**
 * Deeply redacts sensitive fields and safely converts BigInt, Buffer, Error, Date, and circular refs.
 */
export function redactValue(
  value: unknown,
  maxDepth = 6,
  seen = new WeakSet<object>(),
): unknown {
  if (value === null || value === undefined) return value;

  const t = typeof value;
  if (t === 'boolean' || t === 'number') return value;
  if (t === 'bigint') return (value as bigint).toString();
  if (t === 'string') {
    const s = value as string;
    return s.length > 500 ? `${s.slice(0, 499)}…` : s;
  }
  if (t === 'symbol') return value.toString();
  if (t === 'function') return '[Function]';

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '[InvalidDate]' : value.toISOString();
  }
  if (Buffer.isBuffer(value)) {
    return `[Buffer(${value.byteLength} bytes)]`;
  }
  if (value instanceof Error) {
    return serializeError(value);
  }

  if (typeof value === 'object') {
    const obj = value as object;
    if (seen.has(obj)) return '[Circular]';
    if (maxDepth <= 0) return '[MaxDepth]';

    seen.add(obj);
    try {
      if (Array.isArray(value)) {
        const limit = 50;
        const sliced = value
          .slice(0, limit)
          .map((item) => redactValue(item, maxDepth - 1, seen));
        if (value.length > limit) {
          sliced.push(`[+${value.length - limit} more items]`);
        }
        return sliced;
      }

      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (v === undefined) continue;
        if (isSensitiveKey(k)) {
          out[k] = REDACT_PLACEHOLDER;
        } else {
          out[k] = redactValue(v, maxDepth - 1, seen);
        }
      }
      return out;
    } finally {
      seen.delete(obj);
    }
  }

  return String(value);
}

/**
 * Serializes any value into a redacted JSON string without throwing on BigInt or circular references.
 */
export function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(redactValue(value));
  } catch (err) {
    return JSON.stringify({
      serializationError:
        err instanceof Error ? err.message : 'Unable to serialize log payload',
    });
  }
}
