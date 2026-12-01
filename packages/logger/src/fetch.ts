import { getLogContext } from './context';
import type { BiznexLogger } from './logger';
import type { LogMeta } from './types';

export interface LoggedFetchOptions {
  provider?: string;
  target?: string;
  propagateRequestId?: boolean;
  meta?: LogMeta;
}

/**
 * Wraps global fetch() with high-precision timing and outbound HTTP logging.
 * Never reads or consumes the response body stream and rethrows network errors untouched.
 */
export async function loggedFetch(
  logger: BiznexLogger,
  input: string | URL,
  init?: RequestInit,
  options?: LoggedFetchOptions,
): Promise<Response> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const url = typeof input === 'string' ? input : input.toString();
  const activeRequestId = getLogContext()?.requestId;

  let finalInit = init;
  if (options?.propagateRequestId && activeRequestId) {
    const headers = new Headers(init?.headers);
    if (!headers.has('X-Request-Id')) {
      headers.set('X-Request-Id', activeRequestId);
    }
    finalInit = { ...init, headers };
  }

  const startNs = process.hrtime.bigint();
  try {
    const res = await fetch(input, finalInit);
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    logger.outbound({
      method,
      url,
      statusCode: res.status,
      durationMs,
      provider: options?.provider,
      target: options?.target,
      ok: res.ok,
      meta: options?.meta,
    });
    return res;
  } catch (err) {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    logger.outbound({
      method,
      url,
      durationMs,
      provider: options?.provider,
      target: options?.target,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      meta: options?.meta,
    });
    throw err;
  }
}
