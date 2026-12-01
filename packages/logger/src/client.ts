const SENSITIVE_QUERY_KEYS = [
  'apikey',
  'api_key',
  'api-key',
  'token',
  'password',
  'secret',
  'authorization',
];

export function generateClientRequestId(): string {
  try {
    if (
      typeof globalThis.crypto !== 'undefined' &&
      typeof globalThis.crypto.randomUUID === 'function'
    ) {
      return globalThis.crypto.randomUUID();
    }
  } catch {
    // Fallback below
  }
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function sanitizeClientUrl(rawUrl: string): string {
  const cleaned = rawUrl.replace(/[\r\n\t]+/g, '');
  const qIdx = cleaned.indexOf('?');
  if (qIdx === -1) return cleaned;
  const base = cleaned.slice(0, qIdx);
  const query = cleaned.slice(qIdx + 1);
  const redacted = query
    .split('&')
    .map((part) => {
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) return part;
      const key = part.slice(0, eqIdx).toLowerCase();
      if (SENSITIVE_QUERY_KEYS.some((tok) => key.includes(tok))) {
        return `${part.slice(0, eqIdx)}=[REDACTED]`;
      }
      return part;
    })
    .join('&');
  return `${base}?${redacted}`;
}

export interface BrowserHttpLogEntry {
  method: string;
  path: string;
  statusCode?: number;
  durationMs: number;
  requestId: string;
  retried?: boolean;
  error?: string;
}

export interface BrowserLogger {
  http(entry: BrowserHttpLogEntry): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

function methodColor(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return '#0891b2';
    case 'POST':
      return '#16a34a';
    case 'PUT':
    case 'PATCH':
      return '#d97706';
    case 'DELETE':
      return '#dc2626';
    default:
      return '#64748b';
  }
}

function statusColor(statusCode?: number): string {
  if (!statusCode || statusCode >= 500) return '#dc2626';
  if (statusCode >= 400) return '#d97706';
  if (statusCode >= 300) return '#0891b2';
  return '#16a34a';
}

export function createBrowserLogger(options?: {
  service?: string;
  enabled?: boolean;
}): BrowserLogger {
  const service = (options?.service ?? 'web').toUpperCase();
  const enabled = options?.enabled ?? true;

  return {
    http(entry: BrowserHttpLogEntry) {
      const isFailure =
        Boolean(entry.error) ||
        entry.statusCode === undefined ||
        entry.statusCode >= 400;
      if (!enabled && !isFailure) return;

      const method = entry.method.toUpperCase();
      const path = sanitizeClientUrl(entry.path);
      const statusText =
        entry.statusCode !== undefined ? String(entry.statusCode) : 'NET_ERR';
      const dur =
        entry.durationMs >= 1000
          ? `${(entry.durationMs / 1000).toFixed(2)}s`
          : `${Math.round(entry.durationMs)}ms`;
      const shortReq = entry.requestId.slice(0, 8);
      const retryTag = entry.retried ? ' [RETRIED]' : '';
      const errTag = entry.error ? ` err="${entry.error}"` : '';

      const logFn =
        !entry.statusCode || entry.statusCode >= 500
          ? console.error
          : entry.statusCode >= 400
            ? console.warn
            : console.log;

      logFn(
        `%c ${service} %c ${method} %c ${path} %c ${statusText} %c ${dur}${retryTag} req=${shortReq}${errTag}`,
        'background:#1e3a8a;color:#fff;font-weight:700;border-radius:3px;padding:1px 4px',
        `color:${methodColor(method)};font-weight:700`,
        'color:inherit',
        `color:${statusColor(entry.statusCode)};font-weight:700`,
        'color:#64748b',
      );
    },

    warn(message: string, meta?: Record<string, unknown>) {
      if (!enabled) return;
      console.warn(
        `%c ${service} WARN %c ${message}`,
        'background:#d97706;color:#fff;font-weight:700;border-radius:3px;padding:1px 4px',
        'color:inherit',
        meta ?? '',
      );
    },

    error(message: string, meta?: Record<string, unknown>) {
      console.error(
        `%c ${service} ERROR %c ${message}`,
        'background:#dc2626;color:#fff;font-weight:700;border-radius:3px;padding:1px 4px',
        'color:inherit',
        meta ?? '',
      );
    },
  };
}
