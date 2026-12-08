import type { MiddlewareHandler } from 'hono';
import type { AuthVariables } from './auth.js';

export interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(
  options?: RateLimitOptions,
): MiddlewareHandler<{ Variables: AuthVariables }> {
  const windowMs = options?.windowMs ?? 60_000;
  const maxRequests =
    options?.maxRequests ??
    (Number(process.env.RATE_LIMIT_MAX) > 0 ? Number(process.env.RATE_LIMIT_MAX) : 120);

  const buckets = new Map<string, Bucket>();

  return async (c, next) => {
    const now = Date.now();
    const openId = c.get('openId');
    const ip =
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      c.req.header('x-real-ip') ||
      'unknown';
    const key = openId && openId !== 'local-dev-user' ? `u:${openId}` : `ip:${ip}`;

    let bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count++;
    const remaining = Math.max(0, maxRequests - bucket.count);
    c.header('X-RateLimit-Limit', String(maxRequests));
    c.header('X-RateLimit-Remaining', String(remaining));

    if (bucket.count > maxRequests) {
      return c.json(
        {
          error: 'Too many requests',
          message: '请求过于频繁，请稍后再试',
          retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000),
        },
        429,
      );
    }

    // Periodic lazy cleanup to prevent unbounded memory growth
    if (buckets.size > 5000) {
      for (const [k, b] of buckets.entries()) {
        if (now >= b.resetAt) buckets.delete(k);
      }
    }

    await next();
  };
}
