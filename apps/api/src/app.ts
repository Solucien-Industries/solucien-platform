import { randomUUID } from 'node:crypto';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import Fastify, { type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import cookie from '@fastify/cookie';
import { loadEnv, type Env } from '@solucien/config';
import { migrate, openDatabase, type Db } from '@solucien/database';
import { GoogleProvider, MockProvider, hashToken, safeEqual } from '@solucien/auth/server';
import { hasPermission } from '@solucien/permissions';
import { OzowProvider, PayFastProvider, PaystackProvider, SandboxProvider, StripeProvider, YocoProvider, type PaymentProvider } from '@solucien/payments';

const gzipAsync = promisify(gzip);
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
import { TelemetryService } from './services/telemetry';
import { authRoutes } from './modules/auth';
import { adminRoutes } from './modules/admin';
import { templateRoutes } from './modules/templates';
import { projectRoutes } from './modules/projects';
import { commerceRoutes } from './modules/commerce';
import { securityRoutes } from './modules/security';
import { growthRoutes } from './modules/growth';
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
    trustProxy: parseTrustProxy(env.TRUST_PROXY), bodyLimit: 4 * 1024 * 1024,
    genReqId: (req) => {
      const inbound = String(req.headers['x-request-id'] ?? '').trim();
      return /^[A-Za-z0-9._-]{1,64}$/.test(inbound) ? inbound : `req_${randomUUID()}`;
    },
    frameworkErrors: (err, req, reply) => {
      const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 400;
      const code = status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST';
      return (reply as any).code(status).send({ error: { code, message: 'The request could not be parsed.', requestId: req.id } });
    },
  });

  const t = makeTables(db);
  const settings = new SettingsService(db, env); const secrets = new SecretsService(db, env.SECRETS_ENCRYPTION_KEY);
  const rbac = new RbacService(t); const mail = new MailService(env, t, settings, app.log); const notify = new NotifyService(t, settings, mail);
  const ghCreds = () => ({
    appId: secrets.get('github.appId') ?? env.GITHUB_APP_ID,
    installationId: secrets.get('github.installationId') ?? env.GITHUB_INSTALLATION_ID,
    sourceInstallationId: secrets.get('github.sourceInstallationId') ?? env.GITHUB_SOURCE_INSTALLATION_ID,
    privateKey: secrets.get('github.privateKey') ?? env.GITHUB_PRIVATE_KEY,
  });
  const telemetry = new TelemetryService(db, env);
  const ctx = {
    env, db, log: app.log, t, settings, secrets, rbac, mail, notify, audit: new AuditService(db, t), sessions: new SessionService(t, env, rbac), telemetry,
    providers: opts.providers ?? [
      new SandboxProvider(env.PAYMENTS_SANDBOX_SECRET, env.WEB_URL),
      new PaystackProvider(secrets.get('payments.paystackSecretKey') ?? env.PAYSTACK_SECRET_KEY),
      new PayFastProvider({ merchantId: secrets.get('payments.payfastMerchantId') ?? env.PAYFAST_MERCHANT_ID, merchantKey: secrets.get('payments.payfastMerchantKey') ?? env.PAYFAST_MERCHANT_KEY, passphrase: secrets.get('payments.payfastPassphrase') ?? env.PAYFAST_PASSPHRASE, sandbox: env.PAYFAST_SANDBOX, notifyUrl: `${env.API_URL}/api/v1/payments/webhooks/payfast` }),
      new OzowProvider({ siteCode: secrets.get('payments.ozowSiteCode') ?? env.OZOW_SITE_CODE, privateKey: secrets.get('payments.ozowPrivateKey') ?? env.OZOW_PRIVATE_KEY, apiKey: secrets.get('payments.ozowApiKey') ?? env.OZOW_API_KEY, isTest: env.OZOW_IS_TEST, notifyUrl: `${env.API_URL}/api/v1/payments/webhooks/ozow` }),
      new YocoProvider({ secretKey: secrets.get('payments.yocoSecretKey') ?? env.YOCO_SECRET_KEY, webhookSecret: secrets.get('payments.yocoWebhookSecret') ?? env.YOCO_WEBHOOK_SECRET }),
      new StripeProvider({ secretKey: secrets.get('payments.stripeSecretKey') ?? env.STRIPE_SECRET_KEY, webhookSecret: secrets.get('payments.stripeWebhookSecret') ?? env.STRIPE_WEBHOOK_SECRET }),
    ],
    oauth: [new GoogleProvider(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET), new MockProvider(env.AUTH_MOCK_PROVIDER && env.NODE_ENV !== 'production')],
    provisioner: opts.provisioner ?? (env.GITHUB_MODE === 'live' ? new GithubProvisioner(env, ghCreds) : new SandboxProvisioner(env)),
  } as unknown as AppContext;
  ctx.jobs = new JobRunner(() => ctx);
  ctx.authenticate = async (req: FastifyRequest, optional = false): Promise<AuthUser | null> => {
    const apiKeyHeader = String(req.headers['x-api-key'] ?? '').trim();
    const m = /^Bearer (\S+)$/.exec(String(req.headers.authorization ?? ''));
    const rawKey = apiKeyHeader || (m && m[1]!.startsWith('slk_') ? m[1]! : '');
    if (rawKey) {
      const kRow = db.prepare('SELECT id, user_id, scopes_json, expires_at, revoked_at FROM api_keys WHERE key_hash = ?').get(hashToken(rawKey)) as { id: string; user_id: string; scopes_json?: string; expires_at: string | null; revoked_at: string | null } | undefined;
      if (!kRow || kRow.revoked_at || (kRow.expires_at && new Date(kRow.expires_at) <= new Date())) {
        if (optional) return null;
        throw unauthorized('Invalid or revoked API key.');
      }
      const u = t.users.get(kRow.user_id);
      if (!u || u.status === 'suspended') throw new HttpError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended.');
      db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(new Date().toISOString(), kRow.id);
      let apiKeyScopes: string[] = [];
      try { const parsed = JSON.parse(kRow.scopes_json ?? '[]'); if (Array.isArray(parsed)) apiKeyScopes = parsed.map(String); } catch { apiKeyScopes = []; }
      // Customer API keys never grant admin panel permissions and are restricted to declared scopes.
      return { id: u.id, email: u.email, name: u.name, role: u.role, status: u.status, emailVerifiedAt: u.emailVerifiedAt, sessionId: `apikey:${kRow.id}`, permissions: [], apiKeyScopes };
    }
    if (!m) return null;
    const user = ctx.sessions.resolve(m[1]!);
    if (!user) { if (optional) return null; throw unauthorized('Your session has expired. Please sign in again.'); }
    if (user.status === 'suspended') throw new HttpError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended.');
    return user;
  };

  await app.register(helmet, { crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } });
  const origins = env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  await app.register(cors, { origin: (origin, cb) => cb(null, !origin || origins.includes(origin)), allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Api-Key'], exposedHeaders: ['X-Request-Id'], methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], maxAge: 600 });
  await app.register(rateLimit, { max: env.RATE_LIMIT_MAX, timeWindow: '1 minute', allowList: (req) => req.url.startsWith('/health') });
  await app.register(cookie);

  // Keep the raw body for signature verification (JSON + form-urlencoded ITNs such as PayFast).
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    (req as any).rawBody = body;
    if (!body) return done(null, {});
    try { done(null, JSON.parse(body as string)); } catch { done(new HttpError(400, 'INVALID_JSON', 'The request body is not valid JSON.'), undefined); }
  });
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (req, body, done) => {
    (req as any).rawBody = body;
    const sp = new URLSearchParams(body as string);
    done(null, Object.fromEntries(sp.entries()));
  });
  const reqMetrics = { total: 0, errors5xx: 0, durationMsSum: 0, startedAt: Date.now() };
  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Request-Id', req.id);
    const urlPath = req.url.split('?')[0] ?? '';
    if (
      urlPath.startsWith('/api/v1/auth') ||
      urlPath.startsWith('/api/v1/admin') ||
      urlPath.startsWith('/api/v1/projects') ||
      urlPath.startsWith('/api/v1/payments') ||
      urlPath.startsWith('/api/v1/notifications') ||
      urlPath === '/metrics'
    ) {
      reply.header('Cache-Control', 'no-store');
    } else if (urlPath === '/api/v1/config/public') {
      reply.header('Cache-Control', 'no-cache');
    }
  });
  app.addHook('onResponse', async (_req, reply) => {
    reqMetrics.total++;
    if (reply.statusCode >= 500) reqMetrics.errors5xx++;
    reqMetrics.durationMsSum += reply.elapsedTime;
    telemetry.recordRequest(reply.elapsedTime, reply.statusCode);
  });
  app.addHook('onSend', async (req, reply, payload) => {
    const ae = String(req.headers['accept-encoding'] ?? '');
    if (!/\bgzip\b/i.test(ae) || reply.hasHeader('content-encoding')) return payload;
    const ct = String(reply.getHeader('content-type') ?? '');
    if (!/^(application\/json|text\/)/i.test(ct)) return payload;
    const buf = typeof payload === 'string' ? Buffer.from(payload) : Buffer.isBuffer(payload) ? payload : null;
    if (!buf || buf.length < 1024) return payload;
    const gz = await gzipAsync(buf);
    const prevVary = String(reply.getHeader('vary') ?? '').trim();
    reply.header('Content-Encoding', 'gzip');
    reply.header('Vary', prevVary ? (/\baccept-encoding\b/i.test(prevVary) ? prevVary : `${prevVary}, Accept-Encoding`) : 'Accept-Encoding');
    reply.header('Content-Length', String(gz.length));
    return gz;
  });
  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found', requestId: req.id } }));
  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details, requestId: req.id } });
    if (err.statusCode === 413) return reply.code(413).send({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'The request body is too large.', requestId: req.id } });
    if (err.statusCode === 429) return reply.code(429).send({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again shortly.', requestId: req.id } });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: { code: 'BAD_REQUEST', message: err.message, requestId: req.id } });
    req.log.error({ err }, 'unhandled error');
    telemetry.captureError(err, { code: 'INTERNAL', route: req.url.split('?')[0], method: req.method, statusCode: 500, requestId: req.id, userId: (req as any).user?.id ?? null });
    return reply.code(500).send({ error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.', requestId: req.id } });
  });

  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/health/ready', async (_req, reply) => { try { db.prepare('SELECT 1').get(); return { status: 'ready', provisioning: ctx.provisioner.mode }; } catch { return reply.code(503).send({ status: 'unavailable' }); } });
  app.get('/metrics', async (req, reply) => {
    const m = /^Bearer (\S+)$/.exec(String(req.headers.authorization ?? ''));
    let allowed = false;
    if (m && env.METRICS_TOKEN && safeEqual(m[1]!, env.METRICS_TOKEN)) allowed = true;
    else if (m) {
      const user = ctx.sessions.resolve(m[1]!);
      if (user && user.status === 'active' && hasPermission(user, 'dashboard.view')) allowed = true;
    }
    if (!allowed) throw unauthorized('Metrics require a valid metrics token or dashboard.view permission.');
    const jobRows = db.prepare('SELECT status, COUNT(*) AS n FROM provisioning_jobs GROUP BY status').all() as Array<{ status: string; n: number }>;
    const activeSessions = (db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE revoked_at IS NULL AND expires_at > ?').get(new Date().toISOString()) as { n: number }).n;
    const lat = telemetry.latencyPercentiles();
    const lines = [
      '# HELP solucien_http_requests_total Total HTTP requests handled.',
      '# TYPE solucien_http_requests_total counter',
      `solucien_http_requests_total ${reqMetrics.total}`,
      '# HELP solucien_http_errors_5xx_total Total 5xx HTTP responses.',
      '# TYPE solucien_http_errors_5xx_total counter',
      `solucien_http_errors_5xx_total ${reqMetrics.errors5xx}`,
      '# HELP solucien_http_request_duration_ms_sum Sum of HTTP request durations in milliseconds.',
      '# TYPE solucien_http_request_duration_ms_sum counter',
      `solucien_http_request_duration_ms_sum ${reqMetrics.durationMsSum.toFixed(2)}`,
      '# HELP solucien_http_request_duration_ms_quantile Request latency quantiles in milliseconds.',
      '# TYPE solucien_http_request_duration_ms_quantile gauge',
      `solucien_http_request_duration_ms_quantile{q="0.5"} ${lat.p50}`,
      `solucien_http_request_duration_ms_quantile{q="0.95"} ${lat.p95}`,
      `solucien_http_request_duration_ms_quantile{q="0.99"} ${lat.p99}`,
      '# HELP solucien_process_uptime_seconds Process uptime in seconds.',
      '# TYPE solucien_process_uptime_seconds gauge',
      `solucien_process_uptime_seconds ${((Date.now() - reqMetrics.startedAt) / 1000).toFixed(1)}`,
      '# HELP solucien_active_sessions Active non-expired sessions.',
      '# TYPE solucien_active_sessions gauge',
      `solucien_active_sessions ${activeSessions}`,
      '# HELP solucien_provisioning_jobs Provisioning jobs by status.',
      '# TYPE solucien_provisioning_jobs gauge',
      ...jobRows.map((r) => `solucien_provisioning_jobs{status="${r.status}"} ${r.n}`),
    ];
    return reply.type('text/plain; version=0.0.4; charset=utf-8').send(lines.join('\n') + '\n');
  });

  rbac.seedDefaults();
  const all = new Routes();
  for (const part of [authRoutes(ctx), securityRoutes(ctx), templateRoutes(ctx), projectRoutes(ctx), commerceRoutes(ctx), growthRoutes(ctx), adminRoutes(ctx)]) all.defs.push(...part.defs);
  registerRoutes(app, ctx, all);

  const spec = buildOpenApi(all, { title: 'Solucien Platform API', version: '1.0.0' });
  app.get('/api/v1/openapi.json', async () => spec);
  if (env.NODE_ENV !== 'production') {
    app.get('/docs', async (_req, reply) => reply.header('Content-Security-Policy', "default-src 'none'; script-src https://cdn.jsdelivr.net 'unsafe-inline'; style-src https://cdn.jsdelivr.net 'unsafe-inline'; img-src data: https:; connect-src 'self'").type('text/html').send(
      `<!doctype html><html><head><meta charset="utf-8"><title>Solucien API</title><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14/swagger-ui.css"></head><body><div id="ui"></div><script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14/swagger-ui-bundle.js"></script><script>SwaggerUIBundle({url:'/api/v1/openapi.json',dom_id:'#ui'})</script></body></html>`));
  }

  await bootstrap(ctx);
  let maintTimer: ReturnType<typeof setInterval> | null = null;
  if (opts.autostartJobs ?? env.NODE_ENV !== 'test') {
    ctx.jobs.start();
    // Prune webhook replay logs older than 30 days and reconcile stale pending live transactions.
    maintTimer = setInterval(() => {
      try {
        const cutoff30d = new Date(Date.now() - 30 * 24 * 3600_000).toISOString();
        db.prepare('DELETE FROM webhook_events WHERE received_at < ?').run(cutoff30d);
        const cutoff2m = new Date(Date.now() - 2 * 60_000).toISOString();
        const stale = db.prepare("SELECT id, order_id, provider, provider_ref FROM transactions WHERE status = 'pending' AND provider != 'sandbox' AND created_at < ? LIMIT 20").all(cutoff2m) as Array<{ id: string; order_id: string; provider: string; provider_ref: string }>;
        for (const tx of stale) {
          const prov = ctx.providers.find((p) => p.id === tx.provider);
          if (!prov || !prov.isConfigured()) continue;
          void prov.verify(tx.provider_ref).then((v) => {
            if (v.status === 'succeeded' || v.status === 'failed') {
              ctx.audit.record(null, null, { action: `payment.reconciled_${v.status}`, entityType: 'transaction', entityId: tx.id, meta: { provider: tx.provider } });
            }
          }).catch(() => undefined);
        }
      } catch { /* ignore background maintenance errors */ }
    }, 5 * 60_000);
    maintTimer.unref?.();
  }
  app.addHook('onClose', async () => { if (maintTimer) clearInterval(maintTimer); ctx.jobs.stop(); });
  return { app, ctx };
}
