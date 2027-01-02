import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { ALL_PERMISSIONS } from '@solucien/permissions';
import { hashToken } from '@solucien/auth/server';
import { createTestApp, DEMO_PASSWORD, type TestApp } from '../helpers';

let a: TestApp; const T: Record<string, string> = {};
beforeAll(async () => {
  a = await createTestApp();
  for (const r of ['admin', 'editor', 'reviewer', 'publisher', 'support', 'customer']) T[r] = a.tokenFor(`${r}@solucien.test`);
});
afterAll(() => a.close());

describe('authentication boundary', () => {
  it('every non-public route rejects anonymous callers', async () => {
    const spec = (await a.call('GET', '/openapi.json')).body;
    const failures: string[] = [];
    for (const [path, item] of Object.entries<any>(spec.paths)) for (const [method, op] of Object.entries<any>(item)) {
      if (!op.security || op.security.some((x: object) => Object.keys(x).length === 0)) continue; // public or optional-auth
      const url = path.replace(/\{[^}]+\}/g, 'x').replace(/^\/api\/v1/, '');
      const res = await a.call(method.toUpperCase(), url, { body: method === 'get' ? undefined : {} });
      if (res.status !== 401) failures.push(`${method.toUpperCase()} ${path} → ${res.status} (expected 401)`);
    }
    expect([...new Set(failures)]).toEqual([]);
  });
  it('rejects malformed, forged and expired bearer tokens', async () => {
    for (const t of ['garbage', 'sl_' + 'A'.repeat(43), '']) expect((await a.call('GET', '/auth/me', { headers: { authorization: `Bearer ${t}` } })).status).toBe(401);
    const tok = a.tokenFor('customer@solucien.test');
    a.ctx.db.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00Z' WHERE token_hash = ?").run(hashToken(tok)); // expire only this session
    expect((await a.call('GET', '/auth/me', { token: tok })).status).toBe(401);
  });
  it('never returns password hashes or token hashes from any user-facing endpoint', async () => {
    const t = a.tokenFor('admin@solucien.test');
    const sup = a.ctx.t.users.find({ email: 'support@solucien.test' });
    for (const u of ['/auth/me', '/admin/users', '/auth/sessions']) expect((await a.call('GET', u, { token: t })).raw).not.toMatch(/scrypt\$|password_?hash|token_?hash/i);
    const noopPatch = await a.call('PATCH', `/admin/users/${sup.id}`, { token: t, body: { role: sup.role, status: sup.status } });
    expect(noopPatch.status).toBe(200);
    expect(noopPatch.raw).not.toMatch(/scrypt\$|password_?hash|token_?hash|failedLogins|lockedUntil/i);
  });
});

describe('RBAC matrix', () => {
  const t = (role: string) => a.tokenFor(`${role}@solucien.test`);
  const cases: Array<[string, string, string, string, number]> = [
    // role, method, path, description, expected status (body is valid-but-harmless where required)
    ['customer', 'GET', '/admin/dashboard', 'customers cannot reach admin', 403],
    ['customer', 'GET', '/admin/templates', 'customers cannot list admin templates', 403],
    ['customer', 'GET', '/admin/users', 'customers cannot list users', 403],
    ['support', 'GET', '/admin/dashboard', 'support can view the dashboard', 200],
    ['support', 'GET', '/admin/users', 'support can view users', 200],
    ['support', 'GET', '/admin/roles', 'support cannot view roles', 403],
    ['support', 'GET', '/admin/audit', 'support cannot read the audit log', 403],
    ['support', 'GET', '/admin/sources', 'support can see sources', 200],
    ['support', 'GET', '/admin/promotions', 'support cannot view promotions', 403],
    ['editor', 'GET', '/admin/templates', 'editors can list templates', 200],
    ['editor', 'GET', '/admin/provisioning', 'editors cannot view provisioning', 403],
    ['editor', 'GET', '/admin/transactions', 'editors cannot view payments', 403],
    ['reviewer', 'GET', '/admin/templates', 'reviewers can list templates', 200],
    ['reviewer', 'GET', '/admin/projects', 'reviewers cannot search customer projects', 403],
    ['publisher', 'GET', '/admin/provisioning', 'publishers can view provisioning', 200],
    ['admin', 'GET', '/admin/roles', 'admin can view roles', 200],
    ['admin', 'GET', '/admin/transactions', 'admin can view transactions', 200],
  ];
  for (const [role, method, path, desc, expected] of cases) it(`${role}: ${desc}`, async () => expect((await a.call(method, path, { token: t(role) })).status).toBe(expected));

  it('payment.view exposes payment settings only, never the rest of the platform configuration', async () => {
    const res = await a.call('GET', '/admin/config', { token: t('support') });
    expect(res.status).toBe(200); expect(res.data.payments).toBeTruthy(); expect(res.data.brand).toBeUndefined(); expect(res.data.modules).toBeUndefined(); expect(res.data.auth).toBeUndefined();
    expect((await a.call('GET', '/admin/config', { token: t('admin') })).data.brand).toBeTruthy();
  });
  it('only a super admin can manage roles; admins cannot escalate', async () => {
    const body = { label: 'Escalated', description: '', permissions: ALL_PERMISSIONS };
    expect((await a.call('PUT', '/admin/roles/support', { token: t('support'), body })).status).toBe(403);
    const admin = a.ctx.t.users.find({ email: 'admin@solucien.test' }); a.ctx.t.users.update(admin.id, { role: 'admin' });
    const lowered = a.tokenFor('admin@solucien.test');
    expect((await a.call('PUT', '/admin/roles/support', { token: lowered, body })).status).toBe(403);
    const sup = a.ctx.t.users.find({ email: 'support@solucien.test' });
    expect((await a.call('PATCH', `/admin/users/${sup.id}`, { token: lowered, body: { role: 'super_admin' } })).status).toBe(403);
    expect((await a.call('PATCH', `/admin/users/${admin.id}`, { token: lowered, body: { role: 'super_admin' } })).status).toBe(403); // no self-promotion
    a.ctx.t.users.update(admin.id, { role: 'super_admin' });
  });
  it('role permission edits take effect immediately and are audited', async () => {
    const root = a.tokenFor('admin@solucien.test');
    const role = await a.call('POST', '/admin/roles', { token: root, body: { id: 'auditor', label: 'Auditor', description: 'Read-only audit access', permissions: ['admin.access', 'audit.view'] } });
    expect(role.status).toBe(201);
    const id = a.ctx.t.users.find({ email: 'reviewer@solucien.test' }).id;
    await a.call('PATCH', `/admin/users/${id}`, { token: root, body: { role: 'auditor' } });
    const tok = a.tokenFor('reviewer@solucien.test');
    expect((await a.call('GET', '/admin/audit', { token: tok })).status).toBe(200);
    expect((await a.call('GET', '/admin/templates', { token: tok })).status).toBe(403);
    await a.call('PUT', '/admin/roles/auditor', { token: root, body: { label: 'Auditor', description: '', permissions: ['admin.access'] } });
    expect((await a.call('GET', '/admin/audit', { token: tok })).status).toBe(403);
    const events = (await a.call('GET', '/admin/audit?entityType=role', { token: root })).data.map((e: any) => e.action);
    expect(events).toEqual(expect.arrayContaining(['role.created', 'role.updated']));
  });
  it('rejects unknown permissions and edits to the super admin role', async () => {
    const root = a.tokenFor('admin@solucien.test');
    expect((await a.call('PUT', '/admin/roles/support', { token: root, body: { label: 'Support', description: '', permissions: ['made.up'] } })).status).toBe(400);
    expect((await a.call('PUT', '/admin/roles/super_admin', { token: root, body: { label: 'Super', description: '', permissions: [] } })).status).toBe(403);
  });
});

describe('secrets and uploads', () => {
  const PEM = '-----BEGIN PRIVATE KEY-----\n' + 'A'.repeat(200) + '\n-----END PRIVATE KEY-----';
  it('GitHub credentials are write-only: stored encrypted, masked on read, never audited in clear', async () => {
    expect((await a.call('PUT', '/admin/github/secrets', { token: T.editor, body: { appId: '123456', installationId: '987654', privateKey: PEM } })).status).toBe(403);
    const put = await a.call('PUT', '/admin/github/secrets', { token: T.admin, body: { appId: '123456', installationId: '987654', privateKey: PEM } });
    expect(put.status).toBe(200); expect(put.data.privateKeyConfigured).toBe(true);
    for (const res of [put, await a.call('GET', '/admin/github/connection', { token: T.support }), await a.call('GET', '/admin/audit', { token: T.admin })]) {
      expect(res.raw).not.toContain('AAAAAAAAAA'); expect(res.raw).not.toContain('987654'); expect(res.raw).not.toContain('PRIVATE KEY');
    }
    const row = a.ctx.db.prepare("SELECT ciphertext FROM secrets WHERE key = 'github.privateKey'").get() as { ciphertext: string };
    expect(Buffer.from(row.ciphertext, 'base64').toString()).not.toContain('PRIVATE KEY');
    expect(a.ctx.secrets.get('github.privateKey')).toBe(PEM);
  });
  it('uploads accept real raster images only and verify content, not just the declared type', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const ok = await a.call('POST', '/admin/assets', { token: T.editor, body: { filename: 'p.png', mime: 'image/png', dataBase64: png.toString('base64') } });
    expect(ok.status).toBe(201);
    const served = await a.app.inject({ method: 'GET', url: ok.data.url });
    expect(served.headers['content-type']).toBe('image/png'); expect(served.headers['x-content-type-options']).toBe('nosniff');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await a.call('POST', '/admin/assets', { token: T.editor, body: { filename: 'x.svg', mime: 'image/svg+xml', dataBase64: svg.toString('base64') } })).status).toBe(415);
    expect((await a.call('POST', '/admin/assets', { token: T.editor, body: { filename: 'x.png', mime: 'image/png', dataBase64: svg.toString('base64') } })).status).toBe(415);
    expect((await a.call('POST', '/admin/assets', { token: T.customer, body: { filename: 'p.png', mime: 'image/png', dataBase64: png.toString('base64') } })).status).toBe(403);
  });
});

describe('transport and error hygiene', () => {
  it('sends security headers and hides stack traces', async () => {
    const res = await a.call('GET', '/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff'); expect(res.headers['x-frame-options']).toBeTruthy(); expect(res.headers['x-request-id']).toBeTruthy();
    const bad = await a.app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { 'content-type': 'application/json' }, payload: '{not json' });
    expect(bad.statusCode).toBe(400); expect(bad.body).not.toMatch(/at .*\.ts|node_modules/);
  });
  it('allows CORS only for configured origins', async () => {
    const ok = await a.app.inject({ method: 'OPTIONS', url: '/api/v1/auth/login', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' } });
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const evil = await a.app.inject({ method: 'OPTIONS', url: '/api/v1/auth/login', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } });
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });
  it('validation errors are structured and do not echo secrets', async () => {
    const res = await a.call('POST', '/auth/login', { body: { email: 'not-an-email', password: DEMO_PASSWORD } });
    expect(res.status).toBe(422); expect(res.error.code).toBe('VALIDATION_ERROR'); expect(res.raw).not.toContain(DEMO_PASSWORD);
  });
  it('production configuration refuses unsafe settings', async () => {
    await expect(createTestApp({ NODE_ENV: 'production', SECRETS_ENCRYPTION_KEY: 'k'.repeat(40), PAYMENTS_SANDBOX_SECRET: 'prod-secret', CORS_ORIGINS: 'https://app.example.com', AUTH_MOCK_PROVIDER: 'true' })).rejects.toThrow(/AUTH_MOCK_PROVIDER/);
    await expect(createTestApp({ NODE_ENV: 'production', SECRETS_ENCRYPTION_KEY: 'k'.repeat(40), PAYMENTS_SANDBOX_SECRET: 'prod-secret', SEED_DEMO_DATA: 'true' })).rejects.toThrow(/demo/i);
    await expect(createTestApp({ NODE_ENV: 'production', SECRETS_ENCRYPTION_KEY: 'short-key', PAYMENTS_SANDBOX_SECRET: 'prod-secret', CORS_ORIGINS: 'https://app.example.com', GITHUB_MODE: 'live' })).rejects.toThrow(/32 characters/i);
  });
  it('sandbox payments cannot be enabled in production even through persisted config', async () => {
    const prod = await createTestApp({ NODE_ENV: 'production', SECRETS_ENCRYPTION_KEY: 'k'.repeat(40), PAYMENTS_SANDBOX_SECRET: 'prod-secret', CORS_ORIGINS: 'https://app.example.com', SEED_DEMO_DATA: 'false', AUTH_MOCK_PROVIDER: 'false', ALLOW_SANDBOX_IN_PRODUCTION: 'true' });
    try {
      prod.ctx.t.users.insert({ id: 'usr_prod_root', email: 'root@example.com', name: 'Root', role: 'super_admin', status: 'active', failedLogins: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      const root = prod.tokenFor('root@example.com');
      const attempt = await prod.call('PATCH', '/admin/config', { token: root, body: { payments: { providers: [{ id: 'sandbox', enabled: true, priority: 100 }] } } });
      expect(attempt.status).toBe(400);
      prod.ctx.settings.set('payments', { methods: ['card'], providers: [{ id: 'sandbox', enabled: true, priority: 100 }], feePercent: 0, feeFixedMinor: 0, taxRatePercent: 0 }, 'usr_prod_root');
      expect(prod.ctx.settings.payments().providers.find((p) => p.id === 'sandbox')?.enabled).toBe(false);
    } finally { await prod.close(); }
  });
  it('enforces customer API key scopes and denies non-scoped routes', async () => {
    const custToken = a.tokenFor('customer@solucien.test');
    const created = await a.call('POST', '/account/api-keys', { token: custToken, body: { name: 'ReadOnlyKey', scopes: ['projects:read'] } });
    expect(created.status).toBe(201);
    const key = created.data.key as string;
    // Allowed: projects:read
    const listRes = await a.call('GET', '/projects', { headers: { 'x-api-key': key } });
    expect(listRes.status).toBe(200);
    // Denied: projects:write
    const writeRes = await a.call('POST', '/projects', { headers: { 'x-api-key': key, 'idempotency-key': 'idem-key-12345' }, body: { templateSlug: 'corporate-website', name: 'Nope' } });
    expect(writeRes.status).toBe(403);
    expect(writeRes.error.code).toBe('INSUFFICIENT_SCOPE');
    // Denied: billing/payments has no API key scope
    const payRes = await a.call('GET', '/payments/transactions', { headers: { 'x-api-key': key } });
    expect(payRes.status).toBe(403);
    expect(payRes.error.code).toBe('INSUFFICIENT_SCOPE');
  });
  it('accepts form-urlencoded PayFast webhooks without 415 and audits invalid signatures', async () => {
    const res = await a.app.inject({
      method: 'POST',
      url: '/api/v1/payments/webhooks/payfast',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'm_payment_id=ord_x&payment_status=COMPLETE&signature=deadbeef',
    });
    expect(res.statusCode).toBe(401);
    const row = a.ctx.db.prepare("SELECT action FROM audit_events WHERE action = 'payment.webhook_invalid_signature' LIMIT 1").get();
    expect(row).toBeTruthy();
  });
});
