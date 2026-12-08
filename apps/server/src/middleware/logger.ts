import type { MiddlewareHandler } from 'hono';
import type { AuthVariables } from './auth.js';

export const requestLoggerMiddleware: MiddlewareHandler<{ Variables: AuthVariables }> = async (
  c,
  next,
) => {
  const start = Date.now();
  await next();
  const durationMs = Date.now() - start;
  if (process.env.NODE_ENV !== 'test') {
    const openId = c.get('openId') || '-';
    console.log(
      `[lets-meet] ${c.req.method} ${c.req.path} ${c.res.status} ${durationMs}ms uid=${openId}`,
    );
  }
};
