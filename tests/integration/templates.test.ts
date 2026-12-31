import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, type TestApp } from '../helpers';

let a: TestApp; let editor: string, reviewer: string, publisher: string, admin: string, support: string, customer: string;
beforeAll(async () => {
  a = await createTestApp();
  editor = a.tokenFor('editor@solucien.test'); reviewer = a.tokenFor('reviewer@solucien.test'); publisher = a.tokenFor('publisher@solucien.test');
  admin = a.tokenFor('admin@solucien.test'); support = a.tokenFor('support@solucien.test'); customer = a.tokenFor('customer@solucien.test');
});
afterAll(() => a.close());

const meta = { summary: 'A thoroughly described template for testing the lifecycle.', description: 'x'.repeat(80), category: 'Websites', features: ['One'], platforms: ['Web'], technologies: ['React'], docsUrl: 'https://docs.example.com/t' };

describe('template lifecycle end to end', () => {
  let id: string; let vid: string;
  it('catalogue editors can draft but a draft is invisible to customers', async () => {
    const c = await a.call('POST', '/admin/templates', { token: editor, body: { name: 'Lifecycle Demo', ...meta } });
    expect(c.status).toBe(201); id = c.data.id; expect(c.data.status).toBe('draft');
    expect((await a.call('GET', `/templates/${c.data.slug}`)).status).toBe(404);
    const list = await a.call('GET', '/templates?pageSize=100');
    expect(list.data.some((t: any) => t.id === id)).toBe(false);
  });

  it('only people with manage_source can pin a version, and only from approved sources', async () => {
    const body = { version: '1.0.0', refType: 'tag', ref: 'v1.0.0', sourceOrg: 'demo-templates', sourceRepo: 'corporate-website' };
    expect((await a.call('POST', `/admin/templates/${id}/versions`, { token: editor, body })).status).toBe(403);
    const bad = await a.call('POST', `/admin/templates/${id}/versions`, { token: admin, body: { ...body, sourceOrg: 'random-org', sourceRepo: 'evil' } });
    expect(bad.status).toBe(422); expect(bad.error.code).toBe('SOURCE_NOT_APPROVED');
    const ok = await a.call('POST', `/admin/templates/${id}/versions`, { token: admin, body });
    expect(ok.status).toBe(201); vid = ok.data.versions[0].id;
    expect(ok.data.versions[0].commitSha).toMatch(/^[0-9a-f]{40}$/);
    const dup = await a.call('POST', `/admin/templates/${id}/versions`, { token: admin, body });
    expect(dup.status).toBe(409);
  });

  it('pinned references are immutable at the database level', () => {
    expect(() => a.ctx.db.prepare('UPDATE template_versions SET commit_sha = ? WHERE id = ?').run('f'.repeat(40), vid)).toThrow(/immutable/);
  });

  it('enforces separation of duties across the workflow', async () => {
    const t = (action: string, token: string, extra: object = {}) => a.call('POST', `/admin/templates/${id}/transition`, { token, body: { action, ...extra } });
    expect((await t('submit', support)).status).toBe(403);
    expect((await t('submit', editor)).status).toBe(200);
    expect((await t('approve', editor)).status).toBe(403);             // editors cannot approve
    expect((await t('publish', publisher)).status).toBe(409);          // not approved yet
    expect((await t('reject', reviewer)).status).toBe(400);            // rejection needs notes
    const rej = await t('reject', reviewer, { notes: 'Add security scan results.' });
    expect(rej.data.status).toBe('draft'); expect(rej.data.reviewNotes).toMatch(/security/);
    expect((await t('submit', editor)).status).toBe(200);
    expect((await t('approve', reviewer)).data.status).toBe('approved');
    const blocked = await t('publish', publisher);                      // checks still pending
    expect(blocked.status).toBe(422); expect(blocked.error.code).toBe('NOT_READY_TO_PUBLISH');
    expect(blocked.error.details.map((d: any) => d.key)).toContain('checks');
  });

  it('publishes once checks pass, and the template appears in the catalogue with its pinned version', async () => {
    expect((await a.call('PUT', `/admin/templates/${id}/versions/${vid}/checks`, { token: admin, body: { ci: 'passed', security: 'passed', dependencies: 'passed', docs: 'passed', license: 'passed' } })).status).toBe(200);
    const pub = await a.call('POST', `/admin/templates/${id}/transition`, { token: publisher, body: { action: 'publish' } });
    expect(pub.status).toBe(200); expect(pub.data.status).toBe('published');
    const detail = await a.call('GET', `/templates/${pub.data.slug}`);
    expect(detail.status).toBe(200); expect(detail.data.versionInfo.version).toBe('1.0.0');
    const audit = await a.call('GET', `/admin/audit?entityType=template&entityId=${id}`, { token: editor });
    expect(audit.data.map((e: any) => e.action)).toEqual(expect.arrayContaining(['template.created', 'template.submit', 'template.approve', 'template.reject', 'template.publish']));
  });

  it('a new version of a live template does not interrupt the published one, and publishing supersedes the old', async () => {
    const v2 = await a.call('POST', `/admin/templates/${id}/versions`, { token: admin, body: { version: '1.1.0', refType: 'tag', ref: 'v1.1.0', sourceOrg: 'demo-templates', sourceRepo: 'corporate-website' } });
    const v2id = v2.data.versions[0].id;
    await a.call('PUT', `/admin/templates/${id}/versions/${v2id}/checks`, { token: admin, body: { ci: 'passed', security: 'passed', dependencies: 'passed', docs: 'passed', license: 'passed' } });
    await a.call('POST', `/admin/templates/${id}/transition`, { token: editor, body: { action: 'submit', versionId: v2id } });
    await a.call('POST', `/admin/templates/${id}/transition`, { token: reviewer, body: { action: 'approve', versionId: v2id } });
    expect((await a.call('GET', `/templates/${v2.data.slug}`)).data.versionInfo.version).toBe('1.0.0'); // still serving 1.0.0
    const pub = await a.call('POST', `/admin/templates/${id}/transition`, { token: publisher, body: { action: 'publish', versionId: v2id } });
    expect(pub.data.versions.find((v: any) => v.version === '1.0.0').status).toBe('superseded');
    expect((await a.call('GET', `/templates/${v2.data.slug}`)).data.versionInfo.version).toBe('1.1.0');
  });

  it('deprecation removes it from the catalogue and archiving requires deprecation first', async () => {
    expect((await a.call('POST', `/admin/templates/${id}/transition`, { token: publisher, body: { action: 'archive' } })).status).toBe(409);
    expect((await a.call('POST', `/admin/templates/${id}/transition`, { token: publisher, body: { action: 'deprecate' } })).data.status).toBe('deprecated');
    const list = await a.call('GET', '/templates?pageSize=100');
    expect(list.data.some((t: any) => t.id === id)).toBe(false);
    expect((await a.call('POST', `/admin/templates/${id}/transition`, { token: publisher, body: { action: 'archive' } })).data.status).toBe('archived');
  });
});

describe('public catalogue', () => {
  it('lists only published templates and supports search, filters, facets and sorting', async () => {
    const all = await a.call('GET', '/templates?pageSize=100');
    const names = all.data.map((t: any) => t.name);
    expect(names).toContain('Corporate Website'); expect(names).not.toContain('Restaurant Ordering App'); expect(names).not.toContain('Legacy Portfolio Site'); expect(names).not.toContain('Real Estate Listings');
    expect((await a.call('GET', '/templates?q=booking')).data[0].name).toBe('Booking & Scheduling');
    expect((await a.call('GET', '/templates?category=E-commerce')).data).toHaveLength(1);
    expect((await a.call('GET', '/templates?platform=iOS')).data.map((t: any) => t.name)).toEqual(['Wallet Mobile App']);
    expect((await a.call('GET', '/templates?sort=name&pageSize=100')).data.map((t: any) => t.name)).toEqual([...names].sort((x: string, y: string) => x.localeCompare(y)));
    const f = await a.call('GET', '/templates/facets'); expect(f.data.categories.length).toBeGreaterThan(3);
    const home = await a.call('GET', '/templates/home'); expect(home.data.featured.length).toBeGreaterThan(0);
  });
  it('treats hostile search input as plain text', async () => {
    const res = await a.call('GET', `/templates?q=${encodeURIComponent("'; DROP TABLE templates;--")}`);
    expect(res.status).toBe(200); expect(res.data).toEqual([]);
    expect((await a.call('GET', '/templates')).status).toBe(200);
  });
  it('unlisted statuses return 404 for direct access', async () => {
    for (const slug of ['restaurant-ordering-app', 'legacy-portfolio-site', 'real-estate-listings']) expect((await a.call('GET', `/templates/${slug}`)).status).toBe(404);
  });
});

describe('metadata editing', () => {
  it('lets editors edit metadata but not feature a template, and audits the change with before/after', async () => {
    const t = a.ctx.t.templates.find({ slug: 'corporate-website' });
    expect((await a.call('PATCH', `/admin/templates/${t.id}`, { token: editor, body: { featured: false } })).status).toBe(403);
    const res = await a.call('PATCH', `/admin/templates/${t.id}`, { token: editor, body: { summary: 'An updated summary for the corporate website template.' } });
    expect(res.status).toBe(200);
    const ev = (await a.call('GET', `/admin/audit?entityType=template&entityId=${t.id}&action=template.metadata`, { token: editor })).data[0];
    expect(ev.before.summary).not.toBe(ev.after.summary);
  });
  it('rejects unknown categories and invalid URLs', async () => {
    const t = a.ctx.t.templates.find({ slug: 'corporate-website' });
    expect((await a.call('PATCH', `/admin/templates/${t.id}`, { token: editor, body: { category: 'Nonsense' } })).status).toBe(400);
    expect((await a.call('PATCH', `/admin/templates/${t.id}`, { token: editor, body: { docsUrl: 'javascript:alert(1)' } })).status).toBe(422);
  });
});
