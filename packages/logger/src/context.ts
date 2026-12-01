import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { LogContext } from './types';

const storage = new AsyncLocalStorage<LogContext>();

const REQUEST_ID_PATTERN = /^[a-zA-Z0-9._:-]{1,128}$/;

/**
 * Generates a cryptographically random UUID v4 request identifier.
 */
export function generateRequestId(): string {
  return randomUUID();
}

/**
 * Validates an inbound X-Request-Id / X-Correlation-Id header value,
 * falling back to a freshly generated UUID when missing or unsafe.
 */
export function resolveRequestId(
  headerValue: string | string[] | undefined,
): string {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (REQUEST_ID_PATTERN.test(trimmed)) {
      return trimmed;
    }
  }
  return generateRequestId();
}

/**
 * Runs a callback within an AsyncLocalStorage log context merged with any parent context.
 */
export function runWithLogContext<T>(context: LogContext, fn: () => T): T {
  const parent = storage.getStore();
  const merged: LogContext = parent ? { ...parent, ...context } : { ...context };
  return storage.run(merged, fn);
}

/**
 * Returns the active AsyncLocalStorage log context, if any.
 */
export function getLogContext(): LogContext | undefined {
  return storage.getStore();
}

/**
 * Mutates the active AsyncLocalStorage log context with defined fields only.
 */
export function updateLogContext(patch: Partial<LogContext>): void {
  const store = storage.getStore();
  if (!store) return;
  for (const [key, value] of Object.entries(patch) as Array<
    [keyof LogContext, LogContext[keyof LogContext]]
  >) {
    if (value !== undefined) {
      (store as Record<string, unknown>)[key] = value;
    }
  }
}
