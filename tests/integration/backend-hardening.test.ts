import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { PaystackProvider } from '@solucien/payments';
import { GithubProvisioner, ProvisionError } from '../../apps/api/src/services/provisioner';
import { loadEnv } from '@solucien/config';
import { createTestApp, type TestApp } from '../helpers';

const METRICS_TOKEN = 'metrics-secret-token-123456';
let a: TestApp;
let admin: string;
let cust: string;

beforeAll(async () => {
  a = await createTestApp({ METRICS_TOKEN });
  admin = a.tokenFor('admin@solucien.test');
  cust = a.tokenFor('customer@solucien.test');
});
afterAll(() => a.close());

describe('HTTP hardening, caching, compression, metrics and OpenAPI', () => {
  it('applies additive index migration 0005_indexes', () => {
    const indexes = new Set(
      (a.ctx.db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as Array<{ name: string }>).map(
        (r) => r.name,
      ),
    );
    for (const expected of [
      'idx_orders_receipt',
      'idx_jobs_project_created',
      'idx_transactions_order',
      'idx_transactions_status_currency',
      'idx_refunds_provider_ref',
      'idx_project_members_user',
      'idx_vouchers_owner_lookup',
    ]) {
      expect(indexes.has(expected), `missing index ${expected}`).toBe(true);
    }
  });

  it('sets Cache-Control: no-store on sensitive endpoints and no-cache on public config', async () => {
    for (const url of ['/auth/me', '/admin/dashboard', '/projects', '/payments/methods?currency=USD', '/notifications']) {
      const r = await a.call('GET', url, { token: admin });
      expect(r.headers['cache-control'], url).toBe('no-store');
    }
    expect((await a.call('GET', '/config/public')).headers['cache-control']).toBe('no-cache');
  });

  it('normalizes 413 PAYLOAD_TOO_LARGE and malformed URL encoding error envelopes', async () => {
    const big = await a.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ email: 'a@b.com', password: 'x'.repeat(5 * 1024 * 1024) }),
    });
    expect(big.statusCode).toBe(413);
    expect(JSON.parse(big.body).error.code).toBe('PAYLOAD_TOO_LARGE');

    const badUrl = await a.app.inject({ method: 'GET', url: '/api/v1/templates/%E0%A4%A' });
    expect(badUrl.statusCode).toBe(400);
    expect(JSON.parse(badUrl.body).error).toMatchObject({ code: 'BAD_REQUEST' });
    expect(JSON.parse(badUrl.body).error.requestId).toBeTruthy();
  });

  it('accepts sanitized inbound X-Request-Id and rejects unsafe values', async () => {
    const ok = await a.call('GET', '/health', { headers: { 'x-request-id': 'trace_abc-123.4' } });
    expect(ok.headers['x-request-id']).toBe('trace_abc-123.4');
    const bad = await a.call('GET', '/health', { headers: { 'x-request-id': 'bad value with spaces!' } });
    expect(String(bad.headers['x-request-id'])).toMatch(/^req_/);
  });

  it('compresses large JSON responses with gzip when requested', async () => {
    const res = await a.app.inject({
      method: 'GET',
      url: '/api/v1/openapi.json',
      headers: { 'accept-encoding': 'gzip' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(String(res.headers['vary'])).toMatch(/accept-encoding/i);
    const parsed = JSON.parse(gunzipSync(res.rawPayload).toString('utf8'));
    expect(parsed.openapi).toBe('3.0.3');
  });

  it('protects /metrics with METRICS_TOKEN or dashboard.view permission', async () => {
    expect((await a.app.inject({ method: 'GET', url: '/metrics' })).statusCode).toBe(401);
    expect((await a.app.inject({ method: 'GET', url: '/metrics', headers: { authorization: `Bearer ${cust}` } })).statusCode).toBe(401);
    const byToken = await a.app.inject({ method: 'GET', url: '/metrics', headers: { authorization: `Bearer ${METRICS_TOKEN}` } });
    expect(byToken.statusCode).toBe(200);
    expect(byToken.body).toContain('solucien_http_requests_total');
    const byAdmin = await a.app.inject({ method: 'GET', url: '/metrics', headers: { authorization: `Bearer ${admin}` } });
    expect(byAdmin.statusCode).toBe(200);
  });

  it('includes response schemas and ErrorEnvelope in OpenAPI', async () => {
    const spec = (await a.call('GET', '/openapi.json')).body;
    expect(spec.components.schemas.ErrorEnvelope).toBeTruthy();
    expect(spec.paths['/api/v1/templates'].get.responses['200'].content['application/json'].schema).toBeTruthy();
    expect(spec.paths['/api/v1/admin/dashboard'].get.responses['401'].content['application/json'].schema.$ref).toBe(
      '#/components/schemas/ErrorEnvelope',
    );
  });

  it('supports early revocation of project access grants and audits it', async () => {
    const p = await a.call('POST', '/projects', {
      token: cust,
      body: { templateSlug: 'corporate-website', name: 'Revoke Grant Co', config: { businessName: 'Secret' } },
      headers: { 'idempotency-key': 'revoke-grant-key-01' },
    });
    const grant = await a.call('POST', `/admin/projects/${p.data.id}/access-grants`, {
      token: admin,
      body: { reason: 'Ticket #999 investigating issue', hours: 2 },
    });
    expect(grant.status).toBe(201);
    expect(grant.data.id).toBeTruthy();
    expect((await a.call('GET', `/admin/projects/${p.data.id}`, { token: admin })).data.config).toEqual({ businessName: 'Secret' });
    expect((await a.call('DELETE', `/admin/projects/${p.data.id}/access-grants/${grant.data.id}`, { token: cust })).status).toBe(403);
    expect((await a.call('DELETE', `/admin/projects/${p.data.id}/access-grants/${grant.data.id}`, { token: admin })).status).toBe(200);
    expect((await a.call('GET', `/admin/projects/${p.data.id}`, { token: admin })).data.config).toBeUndefined();
    const audit = (await a.call('GET', `/admin/audit?entityType=project&entityId=${p.data.id}`, { token: admin })).data;
    expect(audit.some((e: any) => e.action === 'project.access_revoked')).toBe(true);
  });
});

describe('retention cleanup and job runner timeouts', () => {
  it('prunes expired transient rows without deleting audit or ledger records', () => {
    const old = '2020-01-01T00:00:00.000Z';
    const uid = a.ctx.t.users.find({ email: 'customer@solucien.test' }).id;
    a.ctx.t.sessions.insert({
      id: 'ses_old_expired',
      userId: uid,
      tokenHash: 'hash_old_expired',
      createdAt: old,
      lastSeenAt: old,
      expiresAt: old,
      revokedAt: old,
    });
    a.ctx.t.authTokens.insert({
      id: 'tok_old_expired',
      userId: uid,
      type: 'verify_email',
      tokenHash: 'tok_hash_old',
      expiresAt: old,
      usedAt: old,
      createdAt: old,
    });
    a.ctx.t.webhookEvents.insert({ id: 'whk_old', provider: 'sandbox', eventId: 'evt_old_prune', receivedAt: old });
    const auditBefore = (a.ctx.db.prepare('SELECT COUNT(*) AS n FROM audit_events').get() as { n: number }).n;

    const pruned = a.ctx.jobs.pruneExpiredData();
    expect(pruned.sessions).toBeGreaterThanOrEqual(1);
    expect(pruned.authTokens).toBeGreaterThanOrEqual(1);
    expect(pruned.webhookEvents).toBeGreaterThanOrEqual(1);
    expect((a.ctx.db.prepare('SELECT COUNT(*) AS n FROM audit_events').get() as { n: number }).n).toBe(auditBefore);
  });

  it('aborts a hung job via sweepTimeouts and prevents resurrecting an archived project', async () => {
    let aborted = false;
    let releaseArch!: () => void;
    let archStarted!: () => void;
    const archStartedPromise = new Promise<void>((r) => { archStarted = r; });
    const appHung = await createTestApp(
      { JOB_TIMEOUT_MS: '500' },
      {
        provisioner: {
          mode: 'sandbox',
          async listOrgRepos() { return []; },
          async health() {
            return { mode: 'sandbox', healthy: true, checkedAt: new Date().toISOString(), message: 'ok', appId: null, installationId: null, privateKeyConfigured: false, targetOrg: 'demo' };
          },
          async listReleases() { return []; },
          async resolveRef(_o, _r, _t, ref) { return ref; },
          async createRepository(i, signal) {
            if (i.projectName === 'Hung Job') {
              await new Promise<void>((_, reject) => {
                signal?.addEventListener('abort', () => {
                  aborted = true;
                  reject(new ProvisionError('TIMEOUT', 'aborted'));
                });
              });
            }
            if (i.projectName === 'Archive Mid Job') {
              archStarted();
              await new Promise<void>((resolve) => { releaseArch = resolve; });
            }
            return { url: `https://github.com/demo/${i.repoName}`, fullName: `demo/${i.repoName}` };
          },
          async pushTemplate() {},
          async applyConfiguration() {},
        },
      },
    );
    try {
      const cTok = appHung.tokenFor('customer@solucien.test');
      const hung = await appHung.call('POST', '/projects', {
        token: cTok,
        body: { templateSlug: 'corporate-website', name: 'Hung Job', config: { businessName: 'Hung' } },
        headers: { 'idempotency-key': 'hung-job-key-0001' },
      });
      const second = await appHung.call('POST', '/projects', {
        token: cTok,
        body: { templateSlug: 'corporate-website', name: 'Queued Next', config: { businessName: 'Next' } },
        headers: { 'idempotency-key': 'next-job-key-0002' },
      });
      const tickPromise = appHung.ctx.jobs.tick();
      await new Promise((r) => setTimeout(r, 10));
      appHung.ctx.db.prepare("UPDATE provisioning_jobs SET started_at = '2020-01-01T00:00:00.000Z' WHERE project_id = ?").run(hung.data.id);
      await appHung.ctx.jobs.tick(); // triggers sweepTimeouts while busy
      await tickPromise;
      await appHung.ctx.jobs.tick(); // processes the next queued job
      expect(aborted).toBe(true);
      expect((await appHung.call('GET', `/projects/${hung.data.id}`, { token: cTok })).data.job.errorCode).toBe('TIMEOUT');
      expect((await appHung.call('GET', `/projects/${second.data.id}`, { token: cTok })).data.status).toBe('ready');

      // Archiving a project mid-flight cancels the running job and prevents resurrection
      const arch = await appHung.call('POST', '/projects', {
        token: cTok,
        body: { templateSlug: 'corporate-website', name: 'Archive Mid Job', config: { businessName: 'Arch' } },
        headers: { 'idempotency-key': 'arch-job-key-0003' },
      });
      const archTick = appHung.ctx.jobs.tick();
      await archStartedPromise;
      expect((await appHung.call('POST', `/projects/${arch.data.id}/archive`, { token: cTok, body: { confirmName: 'Archive Mid Job' } })).status).toBe(200);
      releaseArch();
      await archTick;
      expect((await appHung.call('GET', `/projects/${arch.data.id}`, { token: cTok })).status).toBe(404);
      const jobRow = appHung.ctx.db.prepare('SELECT status FROM provisioning_jobs WHERE project_id = ?').get(arch.data.id) as { status: string };
      expect(jobRow.status).toBe('cancelled');
      const projRow = appHung.ctx.db.prepare('SELECT status FROM projects WHERE id = ?').get(arch.data.id) as { status: string };
      expect(projRow.status).toBe('archived');
    } finally {
      await appHung.close();
    }
  });
});

describe('Paystack webhook hardening and transactional deduplication', () => {
  const SECRET = 'paystack-test-secret';
  const sign = (raw: string) => createHmac('sha512', SECRET).update(raw).digest('hex');

  it('ignores unhandled Paystack events and finalizes pending refunds via refund.processed', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/transaction/initialize')) {
        return new Response(JSON.stringify({ status: true, data: { reference: 'pst_ref_1', authorization_url: 'https://checkout.paystack.test/pst_ref_1' } }), { status: 200 });
      }
      if (url.endsWith('/refund')) {
        return new Response(JSON.stringify({ status: true, data: { id: 4242, status: 'pending' } }), { status: 200 });
      }
      return new Response(JSON.stringify({ status: false }), { status: 404 });
    };
    const appPay = await createTestApp(
      {},
      { providers: [new PaystackProvider(SECRET, mockFetch)] },
    );
    try {
      const adm = appPay.tokenFor('admin@solucien.test');
      const usr = appPay.tokenFor('customer@solucien.test');
      await appPay.call('PATCH', '/admin/config', {
        token: adm,
        body: { payments: { providers: [{ id: 'paystack', enabled: true, priority: 100 }] } },
      });
      const tpl = (await appPay.call('GET', '/templates/storefront-commerce')).data;
      const co = await appPay.call('POST', '/payments/checkout', {
        token: usr,
        body: { currency: 'USD', method: 'card', lines: [{ type: 'template', templateId: tpl.id, quantity: 1 }] },
        headers: { 'idempotency-key': 'paystack-key-0001' },
      });
      expect(co.status).toBe(200);

      // Unknown event returns 200 ignored (no retry storm)
      const ignoredRaw = JSON.stringify({ event: 'transfer.success', data: { id: 9, reference: 'x' } });
      const ignoredRes = await appPay.app.inject({
        method: 'POST',
        url: '/api/v1/payments/webhooks/paystack',
        headers: { 'content-type': 'application/json', 'x-paystack-signature': sign(ignoredRaw) },
        payload: ignoredRaw,
      });
      expect(ignoredRes.statusCode).toBe(200);
      expect(JSON.parse(ignoredRes.body).data.ignored).toBe(true);

      // Settle payment
      const paidRaw = JSON.stringify({ event: 'charge.success', data: { id: 100, reference: 'pst_ref_1', amount: 14900 } });
      const paidRes = await appPay.app.inject({
        method: 'POST',
        url: '/api/v1/payments/webhooks/paystack',
        headers: { 'content-type': 'application/json', 'x-paystack-signature': sign(paidRaw) },
        payload: paidRaw,
      });
      expect(paidRes.statusCode).toBe(200);

      // Initiate pending refund — status stays succeeded until refund.processed webhook arrives
      const rfd = await appPay.call('POST', `/admin/transactions/${co.data.transaction.id}/refund`, {
        token: adm,
        body: { amountMinor: 14900, reason: 'Customer request' },
      });
      expect(rfd.status).toBe(200);
      expect(rfd.data.status).toBe('succeeded');
      expect(rfd.data.refundedMinor).toBe(14900);

      // Deliver refund.processed webhook
      const rfdRaw = JSON.stringify({ event: 'refund.processed', data: { id: 4242, reference: 'pst_ref_1' } });
      const rfdWhk = await appPay.app.inject({
        method: 'POST',
        url: '/api/v1/payments/webhooks/paystack',
        headers: { 'content-type': 'application/json', 'x-paystack-signature': sign(rfdRaw) },
        payload: rfdRaw,
      });
      expect(rfdWhk.statusCode).toBe(200);
      expect(appPay.ctx.t.transactions.get(co.data.transaction.id).status).toBe('refunded');
      expect(appPay.ctx.db.prepare("SELECT COUNT(*) AS n FROM ledger_entries WHERE kind = 'refund' AND transaction_id = ?").get(co.data.transaction.id)).toEqual({ n: 1 });
    } finally {
      await appPay.close();
    }
  });
});

describe('GithubProvisioner mocked HTTP checks', () => {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const env = loadEnv({ GITHUB_MODE: 'live', GITHUB_TARGET_ORG: 'target-org' });

  it('handles missing installationId, preserves rateLimitRemaining=0, invalidates token cache, dereferences nested tags, and rejects non-409 commit checks', async () => {
    const noInstall = new GithubProvisioner(env, () => ({ appId: '1', privateKey }));
    const badHealth = await noInstall.health();
    expect(badHealth.healthy).toBe(false);
    expect(badHealth.message).toMatch(/not configured/i);

    let tokenCalls = 0;
    let commitsStatus = 502;
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/access_tokens')) {
        tokenCalls++;
        return new Response(JSON.stringify({ token: `tok_${tokenCalls}`, expires_at: new Date(Date.now() + 3600_000).toISOString() }), { status: 201 });
      }
      if (url.endsWith('/orgs/target-org')) {
        return new Response(JSON.stringify({ login: 'target-org' }), { status: 200, headers: { 'x-ratelimit-remaining': '0' } });
      }
      if (url.includes('/git/ref/tags/release/v1.0.0')) {
        return new Response(JSON.stringify({ object: { type: 'tag', sha: 'tag1' } }), { status: 200 });
      }
      if (url.includes('/git/tags/tag1')) {
        return new Response(JSON.stringify({ object: { type: 'tag', sha: 'tag2' } }), { status: 200 });
      }
      if (url.includes('/git/tags/tag2')) {
        return new Response(JSON.stringify({ object: { type: 'commit', sha: 'a'.repeat(40) } }), { status: 200 });
      }
      if (url.includes('/commits?per_page=1')) {
        return new Response('', { status: commitsStatus });
      }
      return new Response('', { status: 404 });
    };

    const prov = new GithubProvisioner(env, () => ({ appId: '123', installationId: '456', privateKey }), mockFetch);
    const h = await prov.health();
    expect(h.healthy).toBe(true);
    expect(h.rateLimitRemaining).toBe(0);

    const sha = await prov.resolveRef('src', 'repo', 'tag', 'release/v1.0.0');
    expect(sha).toBe('a'.repeat(40));
    expect(tokenCalls).toBe(1); // cached

    prov.invalidateToken();
    await prov.health();
    expect(tokenCalls).toBe(2); // re-minted after invalidation

    await expect(
      prov.pushTemplate({
        projectId: 'prj_1',
        repoName: 'r1',
        projectName: 'R1',
        templateName: 'T',
        version: '1.0.0',
        org: 'src',
        repo: 'repo',
        commitSha: 'a'.repeat(40),
        attempt: 1,
        config: {},
      }),
    ).rejects.toMatchObject({ code: 'REPO_CHECK_FAILED' });

    commitsStatus = 200; // already populated repo: safe no-op
    await expect(
      prov.pushTemplate({
        projectId: 'prj_1',
        repoName: 'r1',
        projectName: 'R1',
        templateName: 'T',
        version: '1.0.0',
        org: 'src',
        repo: 'repo',
        commitSha: 'a'.repeat(40),
        attempt: 1,
        config: {},
      }),
    ).resolves.toBeUndefined();
  });
});
