import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import cookie from '@fastify/cookie';
import { loadEnv, type Env } from '@solucien/config';
import { migrate, openDatabase, type Db } from '@solucien/database';
import { GoogleProvider, MockProvider } from '@solucien/auth/server';
import { PaystackProvider, SandboxProvider, type PaymentProvider } from '@solucien/payments';
import { makeTables, type AppContext, type AuthUser } from './context';
import { HttpError, Routes, buildOpenApi, registerRoutes, unauthorized } from './http';
import { SettingsService } from './services/settings';
import { SecretsService } from './services/secrets';
import { AuditService } from './services/audit';
import { MailService, NotifyService } from './services/notify';
import { RbacService } from './services/rbac';
import { SessionService } from './services/sessions';
import { GithubProvisioner, SandboxProvisioner, type Provisioner } from './services/provisioner';
import { JobRunner } from './services/jobs';
import { authRoutes } from './modules/auth';
import { adminRoutes } from './modules/admin';
import { templateRoutes } from './modules/templates';
import { projectRoutes } from './modules/projects';
import { commerceRoutes } from './modules/commerce';
import { bootstrap } from './seed';

export interface BuildOptions { env?: Partial<Record<keyof Env, string>>; db?: Db; providers?: PaymentProvider[]; provisioner?: Provisioner; autostartJobs?: boolean; logger?: boolean }

export async function buildApp(opts: BuildOptions = {}) {
  const env = loadEnv({ ...process.env, ...(opts.env as Record<string, string>) });
  const db = opts.db ?? openDatabase(env.DATABASE_PATH);
  migrate(db);

  const parseTrustProxy = (v: string): boolean | string[] => {
    const t = v.trim();
    if (t === 'true') return true;
    if (t === 'false' || !t) return false;
    return t.split(',').map((s) => s.trim()).filter(Boolean);
  };
  const app = Fastify({
    logger: opts.logger === false ? false : { level: env.LOG_LEVEL, redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'] },
    trustProxy: parseTrustProxy(env.TRUST_PROXY), bodyLimit: 4 * 1024 * 1024, genReqId: () => `req_${randomUUID()}`,
  });

  const t = makeTables(db);
  const settings = new SettingsService(db, env); const secrets = new SecretsService(db, env.SECRETS_ENCRYPTION_KEY);
  const rbac = new RbacService(t); const mail = new MailService(env, t, settings, app.log); const notify = new NotifyService(t, settings, mail);
  const ghCreds = () => ({ appId: secrets.get('github.appId') ?? env.GITHUB_APP_ID, installationId: secrets.get('github.installationId') ?? env.GITHUB_INSTALLATION_ID, privateKey: secrets.get('github.privateKey') ?? env.GITHUB_PRIVATE_KEY });
  const ctx = {
    env, db, log: app.log, t, settings, secrets, rbac, mail, notify, audit: new AuditService(db, t), sessions: new SessionService(t, env, rbac),
    providers: opts.providers ?? [new SandboxProvider(env.PAYMENTS_SANDBOX_SECRET, env.WEB_URL), new PaystackProvider(env.PAYSTACK_SECRET_KEY)],
    oauth: [new GoogleProvider(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET), new MockProvider(env.AUTH_MOCK_PROVIDER && env.NODE_ENV !== 'production')],
    provisioner: opts.provisioner ?? (env.GITHUB_MODE === 'live' ? new GithubProvisioner(env, ghCreds) : new SandboxProvisioner(env)),
  } as unknown as AppContext;
  ctx.jobs = new JobRunner(() => ctx);
  ctx.authenticate = async (req: FastifyRequest, optional = false): Promise<AuthUser | null> => {
    const m = /^Bearer (\S+)$/.exec(String(req.headers.authorization ?? ''));
    if (!m) return null;
    const user = ctx.sessions.resolve(m[1]!);
    if (!user) { if (optional) return null; throw unauthorized('Your session has expired. Please sign in again.'); }
    if (user.status === 'suspended') throw new HttpError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended.');
    return user;
  };

  await app.register(helmet, { crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } });
  const origins = env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  await app.register(cors, { origin: (origin, cb) => cb(null, !origin || origins.includes(origin)), allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'], exposedHeaders: ['X-Request-Id'], methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], maxAge: 600 });
  await app.register(rateLimit, { max: env.RATE_LIMIT_MAX, timeWindow: '1 minute', allowList: (req) => req.url.startsWith('/health') });
  await app.register(cookie);

  // Keep the raw JSON body: payment webhooks must be signature-verified over the exact bytes received.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    (req as any).rawBody = body;
    if (!body) return done(null, {});
    try { done(null, JSON.parse(body as string)); } catch { done(new HttpError(400, 'INVALID_JSON', 'The request body is not valid JSON.'), undefined); }
  });
  app.addHook('onRequest', async (req, reply) => { reply.header('X-Request-Id', req.id); });
  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found', requestId: req.id } }));
  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details, requestId: req.id } });
    if (err.statusCode === 429) return reply.code(429).send({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again shortly.', requestId: req.id } });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: { code: 'BAD_REQUEST', message: err.message, requestId: req.id } });
    req.log.error({ err }, 'unhandled error');
    return reply.code(500).send({ error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.', requestId: req.id } });
  });

  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/health/ready', async (_req, reply) => { try { db.prepare('SELECT 1').get(); return { status: 'ready', provisioning: ctx.provisioner.mode }; } catch { return reply.code(503).send({ status: 'unavailable' }); } });

  rbac.seedDefaults();
  const all = new Routes();
  for (const part of [authRoutes(ctx), templateRoutes(ctx), projectRoutes(ctx), commerceRoutes(ctx), adminRoutes(ctx)]) all.defs.push(...part.defs);
  registerRoutes(app, ctx, all);

  const spec = buildOpenApi(all, { title: 'Solucien Platform API', version: '1.0.0' });
  app.get('/api/v1/openapi.json', async () => spec);
  if (env.NODE_ENV !== 'production') {
    app.get('/docs', async (_req, reply) => reply.header('Content-Security-Policy', "default-src 'none'; script-src https://cdn.jsdelivr.net 'unsafe-inline'; style-src https://cdn.jsdelivr.net 'unsafe-inline'; img-src data: https:; connect-src 'self'").type('text/html').send(
      `<!doctype html><html><head><meta charset="utf-8"><title>Solucien API</title><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14/swagger-ui.css"></head><body><div id="ui"></div><script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14/swagger-ui-bundle.js"></script><script>SwaggerUIBundle({url:'/api/v1/openapi.json',dom_id:'#ui'})</script></body></html>`));
  }

  await bootstrap(ctx);
  if (opts.autostartJobs ?? env.NODE_ENV !== 'test') ctx.jobs.start();
  app.addHook('onClose', async () => { ctx.jobs.stop(); });
  return { app, ctx };
}
