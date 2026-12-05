import type { NextFunction, Request, Response } from 'express';

interface RateBucket {
  count: number;
  resetAt: number;
}

interface RouteLimitRule {
  prefix: string;
  maxRequests: number;
  windowMs: number;
}

const DEFAULT_RULES: readonly RouteLimitRule[] = [
  { prefix: '/api/v1/auth/login', maxRequests: 20, windowMs: 60_000 },
  { prefix: '/api/v1/auth/signup', maxRequests: 10, windowMs: 60_000 },
  { prefix: '/api/v1/connect/', maxRequests: 180, windowMs: 60_000 },
  { prefix: '/api/v1/webhooks/', maxRequests: 240, windowMs: 60_000 },
];

export function createApiRateLimitMiddleware(
  rules: readonly RouteLimitRule[] = DEFAULT_RULES,
) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction) => {
    const path = req.originalUrl || req.url || '';
    const rule = rules.find((r) => path.startsWith(r.prefix));
    if (!rule) {
      next();
      return;
    }

    const now = Date.now();
    // Periodic lightweight cleanup to avoid unbounded memory growth
    if (buckets.size > 5000) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }

    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      typeof forwarded === 'string'
        ? forwarded.split(',')[0]?.trim() || req.ip || 'unknown'
        : req.ip || 'unknown';
    const key = `${rule.prefix}:${clientIp}`;

    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + rule.windowMs });
      res.setHeader('X-RateLimit-Limit', String(rule.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(rule.maxRequests - 1));
      next();
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, rule.maxRequests - existing.count);
    res.setHeader('X-RateLimit-Limit', String(rule.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (existing.count > rule.maxRequests) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        statusCode: 429,
        message: 'Too many requests. Please slow down and try again shortly.',
        retryAfterSeconds: retrySec,
      });
      return;
    }

    next();
  };
}
