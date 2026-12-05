import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { createApiRateLimitMiddleware } from './rate-limit.middleware';

function createMockReqRes(url: string, ip = '103.10.20.30') {
  const headers = new Map<string, string>();
  const req = {
    originalUrl: url,
    url,
    ip,
    headers: {},
  } as unknown as Request;

  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const res = {
    setHeader: vi.fn((k: string, v: string) => headers.set(k, v)),
    status,
  } as unknown as Response;

  const next = vi.fn() as unknown as NextFunction;
  return { req, res, next, status, json, headers };
}

describe('createApiRateLimitMiddleware', () => {
  it('passes through unprotected routes without rate limiting', () => {
    const middleware = createApiRateLimitMiddleware([
      { prefix: '/api/v1/auth/login', maxRequests: 2, windowMs: 60_000 },
    ]);
    const { req, res, next } = createMockReqRes('/api/v1/health');
    middleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('blocks requests with HTTP 429 once limit is exceeded for an IP', () => {
    const middleware = createApiRateLimitMiddleware([
      { prefix: '/api/v1/auth/login', maxRequests: 2, windowMs: 60_000 },
    ]);

    const r1 = createMockReqRes('/api/v1/auth/login', '1.2.3.4');
    middleware(r1.req, r1.res, r1.next);
    expect(r1.next).toHaveBeenCalledTimes(1);
    expect(r1.headers.get('X-RateLimit-Remaining')).toBe('1');

    const r2 = createMockReqRes('/api/v1/auth/login', '1.2.3.4');
    middleware(r2.req, r2.res, r2.next);
    expect(r2.next).toHaveBeenCalledTimes(1);
    expect(r2.headers.get('X-RateLimit-Remaining')).toBe('0');

    const r3 = createMockReqRes('/api/v1/auth/login', '1.2.3.4');
    middleware(r3.req, r3.res, r3.next);
    expect(r3.next).not.toHaveBeenCalled();
    expect(r3.status).toHaveBeenCalledWith(429);
    expect(r3.headers.get('Retry-After')).toBeTruthy();

    // A different client IP is unaffected
    const otherIp = createMockReqRes('/api/v1/auth/login', '5.6.7.8');
    middleware(otherIp.req, otherIp.res, otherIp.next);
    expect(otherIp.next).toHaveBeenCalledTimes(1);
  });
});
