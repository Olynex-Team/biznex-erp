const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

const ACCESS_KEY = 'biznex_access_token';
const REFRESH_KEY = 'biznex_refresh_token';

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

async function tryRefreshToken(): Promise<string | null> {
  const { refreshToken } = getStoredTokens();
  if (!refreshToken) return null;

  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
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

  const buildHeaders = (token: string | null): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (auth && token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  };

  let { accessToken } = getStoredTokens();
  let res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: buildHeaders(accessToken),
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 401 && auth) {
    const newAccess = await tryRefreshToken();
    if (newAccess) {
      accessToken = newAccess;
      res = await fetch(`${API_BASE}${path}`, {
        method,
        headers: buildHeaders(accessToken),
        body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
    }
  }

  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as {
      message?: string | string[];
    };
    const msg = Array.isArray(errPayload.message)
      ? errPayload.message.join(', ')
      : errPayload.message || `Request failed (${res.status})`;
    throw new Error(msg);
  }

  return (await res.json()) as T;
}

/**
 * Authenticated binary file download helper (e.g., Bangla-safe ExcelJS .xlsx financial reports).
 */
export async function apiDownload(
  path: string,
  fallbackFilename: string,
): Promise<void> {
  let { accessToken } = getStoredTokens();
  const runFetch = (token: string | null) =>
    fetch(`${API_BASE}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

  let res = await runFetch(accessToken);
  if (res.status === 401) {
    const newAccess = await tryRefreshToken();
    if (newAccess) {
      accessToken = newAccess;
      res = await runFetch(accessToken);
    }
  }

  if (!res.ok) {
    throw new Error(`Export download failed (${res.status})`);
  }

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
