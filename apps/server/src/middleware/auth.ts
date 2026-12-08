import type { MiddlewareHandler } from 'hono';

export interface AuthVariables {
  openId: string;
}

/**
 * WeChat CloudRun automatically injects `x-wx-openid` when called via `wx.cloud.callContainer()`.
 * In local HTTP development, fallback to `x-dev-user-id` or `'local-dev-user'`.
 */
export const wechatAuthMiddleware: MiddlewareHandler<{ Variables: AuthVariables }> = async (
  c,
  next,
) => {
  const wxOpenId = c.req.header('x-wx-openid')?.trim();
  const devUserId = c.req.header('x-dev-user-id')?.trim();
  const openId = wxOpenId || devUserId || 'local-dev-user';
  c.set('openId', openId);
  await next();
};
