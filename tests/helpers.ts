import { buildApp, type BuildOptions } from '../apps/api/src/app';
import { DEMO_PASSWORD } from '../apps/api/src/seed';

export { DEMO_PASSWORD };
type CallOpts = { token?: string; body?: unknown; headers?: Record<string, string> };

export async function createTestApp(env: Record<string, string> = {}, opts: BuildOptions = {}) {
  const { app, ctx } = await buildApp({
    env: { NODE_ENV: 'test', DATABASE_PATH: ':memory:', SEED_DEMO_DATA: 'true', SANDBOX_STAGE_DELAY_MS: '0', AUTH_MOCK_PROVIDER: 'true', RATE_LIMIT_MAX: '100000', LOG_LEVEL: 'silent', ...env } as any,
    logger: false, autostartJobs: false, ...opts,
  });
  /** Mint a session directly so tests do not hit the (rate-limited) login endpoint. */
  const tokenFor = (email: string) => ctx.sessions.create(ctx.t.users.find({ email })!.id, null).token;
  const call = async (method: string, url: string, o: CallOpts = {}) => {
    const res = await app.inject({
      method: method as any, url: url.startsWith('/') && !url.startsWith('/api') && !url.startsWith('/health') ? `/api/v1${url}` : url,
      headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.body !== undefined ? { 'content-type': 'application/json' } : {}), ...o.headers },
      payload: o.body !== undefined ? JSON.stringify(o.body) : undefined,
    });
    let body: any = null; try { body = JSON.parse(res.body); } catch { /* non-JSON */ }
    return { status: res.statusCode, body, data: body?.data, error: body?.error, headers: res.headers, raw: res.body };
  };
  return { app, ctx, call, tokenFor, close: () => app.close() };
}
export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

export const SEEDED = { admin: 'admin@solucien.test', editor: 'editor@solucien.test', reviewer: 'reviewer@solucien.test', publisher: 'publisher@solucien.test', support: 'support@solucien.test', customer: 'customer@solucien.test' };
