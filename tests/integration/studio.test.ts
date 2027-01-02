import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, type TestApp } from '../helpers';

let a: TestApp;
let cust: string;
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

beforeAll(async () => {
  a = await createTestApp();
  cust = a.tokenFor('customer@solucien.test');
});
afterAll(() => a.close());

describe('studio features end to end', () => {
  it('saves, updates, lists, and deletes a Brand Kit', async () => {
    const put1 = await a.call('PUT', '/studio/brand-kits', {
      token: cust,
      body: { name: 'Acme Labs', primaryColor: '#123456', accentColor: '#654321', fontPairing: 'editorial', tagline: 'Crafted software', contactEmail: 'hi@acme.co' },
    });
    expect(put1.status).toBe(200);
    const id = put1.data.id;

    const list = await a.call('GET', '/studio/brand-kits', { token: cust });
    expect(list.status).toBe(200);
    expect(list.data.some((k: any) => k.id === id && k.name === 'Acme Labs')).toBe(true);

    const del = await a.call('DELETE', `/studio/brand-kits/${id}`, { token: cust });
    expect(del.status).toBe(200);
  });

  it('validates magic bytes on customer studio asset uploads', async () => {
    const bad = await a.call('POST', '/studio/assets', {
      token: cust,
      body: { filename: 'evil.svg', dataBase64: Buffer.from('<svg onload=alert(1)>').toString('base64') },
    });
    expect(bad.status).toBe(415);

    const good = await a.call('POST', '/studio/assets', {
      token: cust,
      body: { filename: 'logo.png', dataBase64: PNG_1X1.toString('base64') },
    });
    expect(good.status).toBe(201);
    expect(good.data.id).toMatch(/^ast_/);
  });

  it('manages favorite collection folders without losing saved items on delete', async () => {
    const tpl = a.ctx.t.templates.find({ slug: 'corporate-website' })!;
    const col = await a.call('POST', '/studio/collections', { token: cust, body: { name: 'Client Pitch', color: '#0F766E' } });
    expect(col.status).toBe(201);
    const colId = col.data.id;

    expect((await a.call('POST', `/studio/collections/${colId}/items`, { token: cust, body: { templateId: tpl.id } })).status).toBe(200);
    const listed = await a.call('GET', '/studio/collections', { token: cust });
    expect(listed.data[0].templateIds).toContain(tpl.id);

    expect((await a.call('DELETE', `/studio/collections/${colId}`, { token: cust })).status).toBe(200);
    const favs = await a.call('GET', '/favorites', { token: cust });
    expect(favs.data).toContain(tpl.id);
  });

  it('auto-snapshots project config changes and restores safely', async () => {
    const created = await a.call('POST', '/projects', {
      token: cust,
      headers: { 'Idempotency-Key': 'snap-proj-idem-1' },
      body: { templateSlug: 'corporate-website', name: 'Snap Studio', config: { businessName: 'Initial Name' } },
    });
    expect(created.status).toBe(202);
    const pid = created.data.id;

    const updated = await a.call('PUT', `/projects/${pid}/config`, {
      token: cust,
      body: { config: { businessName: 'Updated Name' } },
    });
    expect(updated.status).toBe(200);

    const snaps = await a.call('GET', `/projects/${pid}/snapshots`, { token: cust });
    expect(snaps.status).toBe(200);
    expect(snaps.data.length).toBeGreaterThanOrEqual(1);
    const prev = snaps.data[0];
    expect(prev.config.businessName).toBe('Initial Name');

    const restored = await a.call('POST', `/projects/${pid}/snapshots/${prev.id}/restore`, { token: cust });
    expect(restored.status).toBe(200);
    expect(restored.data.config.businessName).toBe('Initial Name');
  });

  it('creates public expiring preview shares and accepts pinned comments', async () => {
    const tpl = a.ctx.t.templates.find({ slug: 'corporate-website' })!;
    const shareRes = await a.call('POST', '/studio/previews', {
      token: cust,
      body: {
        templateId: tpl.id,
        title: 'Acme Preview',
        config: { businessName: 'Acme Clinic', primaryColor: '#0F6292' },
        sections: [{ id: 'hero', label: 'Hero', visible: true }],
        presetId: 'ocean',
        expiresInDays: 7,
      },
    });
    expect(shareRes.status).toBe(201);
    const { id, token } = shareRes.data;

    const pub = await a.call('GET', `/studio/previews/public/${token}`);
    expect(pub.status).toBe(200);
    expect(pub.data.share.title).toBe('Acme Preview');

    const comment = await a.call('POST', `/studio/previews/public/${token}/comments`, {
      body: { authorName: 'Client', body: 'Love this hero layout!', pinX: 42.5, pinY: 28.0 },
    });
    expect(comment.status).toBe(201);
    const cid = comment.data.id;

    expect((await a.call('PATCH', `/studio/previews/${id}/comments/${cid}`, { token: cust, body: { resolved: true } })).status).toBe(200);
    expect((await a.call('DELETE', `/studio/previews/${id}`, { token: cust })).status).toBe(200);
    expect((await a.call('GET', `/studio/previews/public/${token}`)).status).toBe(404);
  });
});
