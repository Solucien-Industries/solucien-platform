import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, type TestApp } from '../helpers';

let a: TestApp; let cust: string, other: string, support: string, admin: string;
beforeAll(async () => {
  a = await createTestApp();
  cust = a.tokenFor('customer@solucien.test'); support = a.tokenFor('support@solucien.test'); admin = a.tokenFor('admin@solucien.test');
  a.ctx.t.users.insert({ id: 'usr_other', email: 'other@example.com', name: 'Other Person', role: 'user', status: 'active', failedLogins: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  other = a.tokenFor('other@example.com');
});
afterAll(() => a.close());

const create = (token: string, body: object, key = `key-${Math.random().toString(36).slice(2)}-xxxxxxxx`) =>
  a.call('POST', '/projects', { token, body, headers: { 'idempotency-key': key } });

describe('project creation and provisioning', () => {
  it('requires authentication and an idempotency key', async () => {
    expect((await a.call('POST', '/projects', { body: { templateSlug: 'corporate-website', name: 'X' } })).status).toBe(401);
    expect((await a.call('POST', '/projects', { token: cust, body: { templateSlug: 'corporate-website', name: 'No Key' } })).status).toBe(400);
  });

  it('validates required template configuration', async () => {
    const r = await create(cust, { templateSlug: 'corporate-website', name: 'Missing config', config: {} });
    expect(r.status).toBe(422); expect(r.error.details[0].path).toBe('businessName');
    expect((await create(cust, { templateSlug: 'corporate-website', name: 'Bad colour', config: { businessName: 'A', primaryColor: 'blue' } })).status).toBe(422);
  });

  it('is idempotent: repeating a request never creates a second project or job', async () => {
    const key = 'idem-key-12345678';
    const body = { templateSlug: 'corporate-website', name: 'Idempotent Co', config: { businessName: 'Idempotent Co' } };
    const first = await create(cust, body, key); const second = await create(cust, body, key);
    expect(first.status).toBe(202); expect(second.status).toBe(200); expect(second.data.id).toBe(first.data.id);
    expect(a.ctx.db.prepare("SELECT COUNT(*) n FROM projects WHERE name = 'Idempotent Co'").get()).toEqual({ n: 1 });
    expect(a.ctx.db.prepare('SELECT COUNT(*) n FROM provisioning_jobs WHERE project_id = ?').get(first.data.id)).toEqual({ n: 1 });
  });

  it('provisions through every stage, pinned to the commit recorded at creation, and notifies the owner', async () => {
    const r = await create(cust, { templateSlug: 'corporate-website', name: 'Happy Path', config: { businessName: 'Happy Path' } });
    expect(r.data.status).toBe('provisioning'); expect(r.data.commitSha).toMatch(/^[0-9a-f]{40}$/);
    await a.ctx.jobs.tick();
    const p = await a.call('GET', `/projects/${r.data.id}`, { token: cust });
    expect(p.data.status).toBe('ready'); expect(p.data.job.stages.every((s: any) => s.status === 'done')).toBe(true);
    expect(p.data.repoUrl).toMatch(/github\.com/); expect(p.data.mode).toBe('sandbox');
    const n = await a.call('GET', '/notifications', { token: cust });
    expect(n.data.items.some((x: any) => x.type === 'project_ready')).toBe(true);
  });

  it('a failed job can be retried safely: completed stages are kept and the same repository is reused', async () => {
    const r = await create(cust, { templateSlug: 'corporate-website', name: 'Fail Once', config: { businessName: 'Fail Once' } });
    await a.ctx.jobs.tick();
    let p = (await a.call('GET', `/projects/${r.data.id}`, { token: cust })).data;
    expect(p.status).toBe('failed'); expect(p.job.errorCode).toBe('SANDBOX_SIMULATED_FAILURE');
    const repoBefore = p.repoFullName; expect(repoBefore).toBeTruthy();
    expect(p.job.stages.find((s: any) => s.key === 'repository').status).toBe('done');
    expect(p.job.stages.find((s: any) => s.key === 'template').status).toBe('failed');
    expect((await a.call('POST', `/projects/${r.data.id}/retry`, { token: other })).status).toBe(404);
    expect((await a.call('POST', `/projects/${r.data.id}/retry`, { token: cust })).status).toBe(200);
    await a.ctx.jobs.tick();
    p = (await a.call('GET', `/projects/${r.data.id}`, { token: cust })).data;
    expect(p.status).toBe('ready'); expect(p.repoFullName).toBe(repoBefore); expect(p.job.attempts).toBe(2);
    expect((await a.call('POST', `/projects/${r.data.id}/retry`, { token: cust })).status).toBe(409); // nothing left to retry
  });

  it('can cancel a queued job', async () => {
    const r = await create(cust, { templateSlug: 'corporate-website', name: 'Cancel Me', config: { businessName: 'x' } });
    const job = a.ctx.db.prepare('SELECT id FROM provisioning_jobs WHERE project_id = ?').get(r.data.id) as { id: string };
    expect((await a.call('POST', `/admin/provisioning/${job.id}/cancel`, { token: support })).status).toBe(403);
    expect((await a.call('POST', `/admin/provisioning/${job.id}/cancel`, { token: admin })).data.status).toBe('cancelled');
    await a.ctx.jobs.tick();
    expect((await a.call('GET', `/projects/${r.data.id}`, { token: cust })).data.status).toBe('cancelled');
  });

  it('blocks unavailable, contact-only and unpaid templates', async () => {
    expect((await create(cust, { templateSlug: 'legacy-portfolio-site', name: 'Old', config: { businessName: 'x' } })).error.code).toBe('TEMPLATE_UNAVAILABLE');
    expect((await create(cust, { templateSlug: 'restaurant-ordering-app', name: 'Draft', config: { businessName: 'x' } })).status).toBe(409);
    expect((await create(cust, { templateSlug: 'wallet-mobile-app', name: 'Wallet', config: { businessName: 'x' } })).error.code).toBe('CONTACT_SALES');
    expect((await create(cust, { templateSlug: 'storefront-commerce', name: 'Shop', config: { businessName: 'x', currency: 'USD' } })).status).toBe(402);
  });

  it('stops provisioning if the source approval was revoked after project creation', async () => {
    const r = await create(cust, { templateSlug: 'api-gateway-starter', name: 'Revoked Source', config: { businessName: 'x' } });
    a.ctx.db.prepare("UPDATE approved_sources SET active = 0 WHERE repo = 'api-gateway-starter'").run();
    await a.ctx.jobs.tick();
    expect((await a.call('GET', `/projects/${r.data.id}`, { token: cust })).data.job.errorCode).toBe('SOURCE_NOT_APPROVED');
  });

  it('validates config updates with the same rules as project creation', async () => {
    const r = await create(cust, { templateSlug: 'corporate-website', name: 'Config Check', config: { businessName: 'Valid Co' } });
    expect((await a.call('PUT', `/projects/${r.data.id}/config`, { token: cust, body: { config: { businessName: 'Valid Co', primaryColor: 'not-hex' } } })).status).toBe(422);
    expect((await a.call('PUT', `/projects/${r.data.id}/config`, { token: cust, body: { config: {} } })).status).toBe(422);
    expect((await a.call('PUT', `/projects/${r.data.id}/config`, { token: cust, body: { config: { businessName: 'Updated Co', primaryColor: '#1F4FD8' } } })).status).toBe(200);
  });
});

describe('ownership and collaboration', () => {
  let pid: string;
  beforeAll(async () => { const r = await create(cust, { templateSlug: 'saas-starter', name: 'Team Project', config: { businessName: 'Team' } }); pid = r.data.id; await a.ctx.jobs.tick(); });

  it('hides projects from other customers (404, never 403) on every operation', async () => {
    for (const [m, u, body] of [['GET', `/projects/${pid}`, undefined], ['PATCH', `/projects/${pid}`, { name: 'Hijack' }], ['POST', `/projects/${pid}/archive`, { confirmName: 'Team Project' }], ['POST', `/projects/${pid}/members`, { email: 'other@example.com', role: 'editor' }]] as const)
      expect((await a.call(m, u, { token: other, body })).status).toBe(404);
    expect((await a.call('GET', '/projects', { token: other })).data).toEqual([]);
  });

  it('collaborator roles are enforced', async () => {
    expect((await a.call('POST', `/projects/${pid}/members`, { token: cust, body: { email: 'other@example.com', role: 'viewer' } })).status).toBe(200);
    expect((await a.call('GET', `/projects/${pid}`, { token: other })).data.myRole).toBe('viewer');
    expect((await a.call('PATCH', `/projects/${pid}`, { token: other, body: { name: 'Nope' } })).status).toBe(403);
    await a.call('POST', `/projects/${pid}/members`, { token: cust, body: { email: 'other@example.com', role: 'editor' } });
    expect((await a.call('PATCH', `/projects/${pid}`, { token: other, body: { name: 'Renamed by editor' } })).status).toBe(200);
    expect((await a.call('POST', `/projects/${pid}/archive`, { token: other, body: { confirmName: 'Renamed by editor' } })).status).toBe(403); // owner only
    expect((await a.call('POST', `/projects/${pid}/members`, { token: cust, body: { email: 'nobody@example.com', role: 'viewer' } })).status).toBe(404);
  });

  it('archive and transfer require typing the project name and are audited', async () => {
    expect((await a.call('POST', `/projects/${pid}/transfer`, { token: cust, body: { email: 'other@example.com', confirmName: 'wrong' } })).status).toBe(400);
    expect((await a.call('POST', `/projects/${pid}/transfer`, { token: cust, body: { email: 'other@example.com', confirmName: 'Renamed by editor' } })).status).toBe(200);
    expect((await a.call('GET', `/projects/${pid}`, { token: other })).data.myRole).toBe('owner');
    expect((await a.call('POST', `/projects/${pid}/archive`, { token: other, body: { confirmName: 'Renamed by editor' } })).status).toBe(200);
    expect((await a.call('GET', `/projects/${pid}`, { token: other })).status).toBe(404);
    const actions = (await a.call('GET', `/admin/audit?entityType=project&entityId=${pid}`, { token: admin })).data.map((e: any) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['project.transferred', 'project.archived', 'project.member_added', 'project.created']));
  });
});

describe('support access to customer data', () => {
  it('support can find projects but private configuration is hidden until an audited, time-limited grant exists', async () => {
    const r = await create(cust, { templateSlug: 'corporate-website', name: 'Private Config', config: { businessName: 'Secret Biz' } });
    const list = await a.call('GET', '/admin/projects?q=Private', { token: support });
    expect(list.data[0].ownerEmail).toBe('customer@solucien.test'); expect(list.data[0].config).toBeUndefined();
    const view = await a.call('GET', `/admin/projects/${r.data.id}`, { token: support });
    expect(view.data.config).toBeUndefined(); expect(view.data.configRedacted).toBe(true);
    expect((await a.call('POST', `/admin/projects/${r.data.id}/access-grants`, { token: support, body: { reason: 'Customer ticket #123', hours: 1 } })).status).toBe(403);
    expect((await a.call('POST', `/admin/projects/${r.data.id}/access-grants`, { token: admin, body: { reason: 'short', hours: 1 } })).status).toBe(422);
    expect((await a.call('POST', `/admin/projects/${r.data.id}/access-grants`, { token: a.tokenFor('admin@solucien.test'), body: { reason: 'Investigating failed provisioning ticket #123', hours: 2 } })).status).toBe(201);
    expect((await a.call('GET', `/admin/projects/${r.data.id}`, { token: admin })).data.config).toEqual({ businessName: 'Secret Biz' });
    expect((await a.call('GET', `/admin/projects/${r.data.id}`, { token: support })).data.config).toBeUndefined(); // grant belongs to the grantee only
  });
});
