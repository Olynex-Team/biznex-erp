import {
  createBrowserLogger,
  generateClientRequestId,
} from '@biznex/logger/client';

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

const ACCESS_KEY = 'biznex_access_token';
const REFRESH_KEY = 'biznex_refresh_token';

const clientLogger = createBrowserLogger({
  service: 'web',
  enabled:
    process.env.NODE_ENV !== 'production' ||
    process.env.NEXT_PUBLIC_LOG_REQUESTS === 'true',
});

export function getStoredTokens() {
  if (typeof window === 'undefined') return { accessToken: null, refreshToken: null };
  return {
    accessToken: window.localStorage.getItem(ACCESS_KEY),
    refreshToken: window.localStorage.getItem(REFRESH_KEY),
  };
}

export function setStoredTokens(accessToken: string, refreshToken: string) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ACCESS_KEY, accessToken);
  window.localStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearStoredTokens() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ACCESS_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
}

async function tryRefreshToken(parentRequestId?: string): Promise<string | null> {
  const { refreshToken } = getStoredTokens();
  if (!refreshToken) return null;

  const requestId = parentRequestId || generateClientRequestId();
  const startedAt = performance.now();
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Request-Id': requestId,
      },
      body: JSON.stringify({ refreshToken }),
    });
    const serverReqId = res.headers.get('X-Request-Id') || requestId;
    clientLogger.http({
      method: 'POST',
      path: '/auth/refresh',
      statusCode: res.status,
      durationMs: performance.now() - startedAt,
      requestId: serverReqId,
      ...(res.ok ? {} : { error: `Refresh failed (${res.status})` }),
    });
    if (!res.ok) {
      clearStoredTokens();
      return null;
    }

    const data = (await res.json()) as {
      accessToken: string;
      refreshToken: string;
    };
    setStoredTokens(data.accessToken, data.refreshToken);
    return data.accessToken;
  } catch (err) {
    clientLogger.http({
      method: 'POST',
      path: '/auth/refresh',
      durationMs: performance.now() - startedAt,
      requestId,
      error: err instanceof Error ? err.message : 'Network error',
    });
    throw err;
  }
}

export async function apiRequest<T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    auth?: boolean;
  },
): Promise<T> {
  const method = options?.method ?? 'GET';
  const auth = options?.auth ?? true;
  const requestId = generateClientRequestId();
  const startedAt = performance.now();

  const buildHeaders = (token: string | null): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Request-Id': requestId,
    };
    if (auth && token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  };

  let retried = false;
  try {
    let { accessToken } = getStoredTokens();
    let res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: buildHeaders(accessToken),
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    if (res.status === 401 && auth) {
      const newAccess = await tryRefreshToken(requestId);
      if (newAccess) {
        retried = true;
        accessToken = newAccess;
        res = await fetch(`${API_BASE}${path}`, {
          method,
          headers: buildHeaders(accessToken),
          body:
            options?.body !== undefined
              ? JSON.stringify(options.body)
              : undefined,
        });
      }
    }

    const durationMs = performance.now() - startedAt;
    const serverReqId = res.headers.get('X-Request-Id') || requestId;

    if (!res.ok) {
      const errPayload = (await res.json().catch(() => ({}))) as {
        message?: string | string[];
      };
      const msg = Array.isArray(errPayload.message)
        ? errPayload.message.join(', ')
        : errPayload.message || `Request failed (${res.status})`;
      clientLogger.http({
        method,
        path,
        statusCode: res.status,
        durationMs,
        requestId: serverReqId,
        retried,
        error: msg,
      });
      throw new Error(msg);
    }

    clientLogger.http({
      method,
      path,
      statusCode: res.status,
      durationMs,
      requestId: serverReqId,
      retried,
    });

    return (await res.json()) as T;
  } catch (err) {
    if (!(err instanceof Error && err.message)) {
      clientLogger.http({
        method,
        path,
        durationMs: performance.now() - startedAt,
        requestId,
        retried,
        error: 'Network request failed',
      });
    }
    throw err;
  }
}

/**
 * Authenticated binary file download helper (e.g., Bangla-safe ExcelJS .xlsx financial reports).
 */
export async function apiDownload(
  path: string,
  fallbackFilename: string,
): Promise<void> {
  const requestId = generateClientRequestId();
  const startedAt = performance.now();
  let retried = false;

  let { accessToken } = getStoredTokens();
  const runFetch = (token: string | null) =>
    fetch(`${API_BASE}${path}`, {
      headers: {
        'X-Request-Id': requestId,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

  let res = await runFetch(accessToken);
  if (res.status === 401) {
    const newAccess = await tryRefreshToken(requestId);
    if (newAccess) {
      retried = true;
      accessToken = newAccess;
      res = await runFetch(accessToken);
    }
  }

  const durationMs = performance.now() - startedAt;
  const serverReqId = res.headers.get('X-Request-Id') || requestId;

  if (!res.ok) {
    const msg = `Export download failed (${res.status})`;
    clientLogger.http({
      method: 'GET',
      path,
      statusCode: res.status,
      durationMs,
      requestId: serverReqId,
      retried,
      error: msg,
    });
    throw new Error(msg);
  }

  clientLogger.http({
    method: 'GET',
    path,
    statusCode: res.status,
    durationMs,
    requestId: serverReqId,
    retried,
  });

  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}
