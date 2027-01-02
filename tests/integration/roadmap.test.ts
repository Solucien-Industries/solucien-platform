import { createHmac } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, DEMO_PASSWORD, type TestApp } from '../helpers';
import { totpAt } from '../../apps/api/src/services/totp';
import { isSafeWebhookUrl } from '../../apps/api/src/services/webhooks';
import { PayFastProvider, signPayFastParams, OzowProvider, ozowHashCheck, YocoProvider, WebhookSignatureError } from '@solucien/payments';
import { scoreTemplateMatch } from '../../apps/api/src/services/search';

let a: TestApp;
let admin: string;
let cust: string;

beforeAll(async () => {
  a = await createTestApp();
  admin = a.tokenFor('admin@solucien.test');
  cust = a.tokenFor('customer@solucien.test');
});
afterAll(() => a.close());

describe('17-item roadmap end-to-end verification', () => {
  it('1. repo access: saves optional githubUsername and invites collaborator during provisioning', async () => {
    const r = await a.call('POST', '/projects', {
      token: cust,
      headers: { 'idempotency-key': 'roadmap-collab-001' },
      body: { templateSlug: 'booking-and-scheduling', name: 'Collab Salon', githubUsername: 'octocat', config: { businessName: 'Salon', timezone: 'Africa/Johannesburg' } },
    });
    expect(r.status).toBe(202);
    expect(r.data.githubUsername).toBe('octocat');
    await a.ctx.jobs.tick();
    const after = await a.call('GET', `/projects/${r.data.id}`, { token: cust });
    expect(after.data.status).toBe('ready');
  });

  it('2. 2FA TOTP: setup, enable, challenge login, recovery code single-use, and disable', async () => {
    const email = 'mfa.user@example.com';
    const reg = await a.call('POST', '/auth/register', { body: { name: 'MFA User', email, password: DEMO_PASSWORD } });
    expect(reg.status).toBe(201);
    const tok = reg.data.token as string;

    const setup = await a.call('POST', '/auth/mfa/setup', { token: tok });
    expect(setup.status).toBe(200);
    const code = totpAt(setup.data.secret, Math.floor(Date.now() / 30_000));

    const enabled = await a.call('POST', '/auth/mfa/enable', { token: tok, body: { code } });
    expect(enabled.status).toBe(200);
    expect(enabled.data.recoveryCodes).toHaveLength(8);

    const login1 = await a.call('POST', '/auth/login', { body: { email, password: DEMO_PASSWORD } });
    expect(login1.status).toBe(200);
    expect(login1.data.mfaRequired).toBe(true);
    expect(login1.data.token).toBeUndefined();

    // Wrong code rejected
    const bad = await a.call('POST', '/auth/mfa/verify', { body: { challengeToken: login1.data.challengeToken, code: '000000' } });
    expect(bad.status).toBe(401);

    // Recovery code works once
    const recovery = enabled.data.recoveryCodes[0] as string;
    const ok = await a.call('POST', '/auth/mfa/verify', { body: { challengeToken: login1.data.challengeToken, code: recovery } });
    expect(ok.status).toBe(200);
    expect(ok.data.token).toBeTruthy();

    // Reusing the same recovery code fails
    const login2 = await a.call('POST', '/auth/login', { body: { email, password: DEMO_PASSWORD } });
    const reuse = await a.call('POST', '/auth/mfa/verify', { body: { challengeToken: login2.data.challengeToken, code: recovery } });
    expect(reuse.status).toBe(401);

    // Disable with password
    const dis = await a.call('POST', '/auth/mfa/disable', { token: ok.data.token, body: { password: DEMO_PASSWORD } });
    expect(dis.status).toBe(200);
    expect(dis.data.enabled).toBe(false);
  });

  it('3. POPIA export & account deletion anonymise PII and block login', async () => {
    const email = 'popia@example.com';
    const reg = await a.call('POST', '/auth/register', { body: { name: 'Popia User', email, password: DEMO_PASSWORD } });
    const tok = reg.data.token as string;
    const key = await a.call('POST', '/account/api-keys', { token: tok, body: { name: 'Old Key', scopes: ['projects:read'] } });
    expect(key.status).toBe(201);

    const exp = await a.call('GET', '/auth/me/export', { token: tok });
    expect(exp.status).toBe(200);
    expect(exp.data.profile.email).toBe(email);
    expect(exp.data.format).toBe('solucien-popia-export/v1');

    const del = await a.call('POST', '/auth/me/delete', { token: tok, body: { confirm: 'DELETE', password: DEMO_PASSWORD } });
    expect(del.status).toBe(200);
    expect((await a.call('GET', '/auth/me', { token: tok })).status).toBe(401);
    expect((await a.call('GET', '/projects', { headers: { 'x-api-key': key.data.key } })).status).toBe(401);
    expect((await a.call('POST', '/auth/login', { body: { email, password: DEMO_PASSWORD } })).status).toBe(401);
  });

  it('4. monitoring exposes latency percentiles and /metrics includes quantiles', async () => {
    const mon = await a.call('GET', '/admin/monitoring', { token: admin });
    expect(mon.status).toBe(200);
    expect(mon.data.latencyMs).toHaveProperty('p95');
    const metrics = await a.app.inject({ method: 'GET', url: '/metrics', headers: { authorization: `Bearer ${admin}` } });
    expect(metrics.statusCode).toBe(200);
    expect(metrics.body).toContain('solucien_http_request_duration_ms_quantile{q="0.95"}');
  });

  it('5 & 6. template upgrade PRs and one-click deploy links', async () => {
    const pr = await a.call('POST', '/projects', {
      token: cust,
      headers: { 'idempotency-key': 'roadmap-upgrade-001' },
      body: { templateSlug: 'booking-and-scheduling', name: 'Upgrade Salon', config: { businessName: 'Salon', timezone: 'Africa/Johannesburg' } },
    });
    await a.ctx.jobs.tick();
    const pid = pr.data.id as string;

    const deploy = await a.call('GET', `/projects/${pid}/deploy-links`, { token: cust });
    expect(deploy.status).toBe(200);
    expect(deploy.data.map((d: any) => d.provider)).toEqual(['vercel', 'netlify', 'render', 'cloudflare']);

    // Simulate publishing a newer template version directly
    const tpl = a.ctx.t.templates.find({ slug: 'booking-and-scheduling' });
    const newVid = 'ver_roadmap_200';
    a.ctx.t.versions.insert({
      id: newVid, templateId: tpl.id, version: '2.0.0', refType: 'commit', ref: 'a'.repeat(40), commitSha: 'a'.repeat(40),
      sourceOrg: 'demo-templates', sourceRepo: 'booking-engine', releaseNotes: 'Major upgrade', compatibility: '', breakingChanges: 'Node 22 required',
      checks: { ci: 'passed', security: 'passed', dependencies: 'passed', docs: 'passed', license: 'passed' }, status: 'published',
      createdAt: new Date().toISOString(), publishedAt: new Date().toISOString(),
    });
    a.ctx.t.templates.update(tpl.id, { currentVersionId: newVid });

    const avail = await a.call('GET', `/projects/${pid}/upgrades`, { token: cust });
    expect(avail.status).toBe(200);
    expect(avail.data.latestVersion.version).toBe('2.0.0');

    const opened = await a.call('POST', `/projects/${pid}/upgrades`, { token: cust });
    expect(opened.status).toBe(200);
    expect(opened.data.status).toBe('pr_open');
    expect(opened.data.prUrl).toContain('/pull/');

    // Idempotent repeat returns the same PR
    const opened2 = await a.call('POST', `/projects/${pid}/upgrades`, { token: cust });
    expect(opened2.data.id).toBe(opened.data.id);

    // Post-provisioning setup checklist persists and validates keys
    const chk = await a.call('PATCH', `/projects/${pid}/checklist`, { token: cust, body: { key: 'cloned', done: true } });
    expect(chk.status).toBe(200);
    expect(chk.data.checklist.cloned).toBe(true);
    expect((await a.call('PATCH', `/projects/${pid}/checklist`, { token: cust, body: { key: 'invalid', done: true } })).status).toBe(422);
  });

  it('7. SA payment adapters verify authentic webhooks and reject tampering', () => {
    // PayFast
    const pf = new PayFastProvider({ merchantId: '10000100', merchantKey: '46f0cd694581a', passphrase: 'secret', sandbox: true });
    const pfParams: Record<string, string> = { m_payment_id: 'ord_1', pf_payment_id: 'pf_1', payment_status: 'COMPLETE', amount_gross: '199.00' };
    pfParams.signature = signPayFastParams(pfParams, 'secret');
    const pfBody = new URLSearchParams(pfParams).toString();
    expect(pf.parseWebhook(pfBody, {}).type).toBe('payment.succeeded');
    expect(pf.parseWebhook(pfBody, {}).amountMinor).toBe(19900);
    expect(() => pf.parseWebhook(pfBody.replace('COMPLETE', 'CANCELLED'), {})).toThrow(WebhookSignatureError);

    // Ozow
    const oz = new OzowProvider({ siteCode: 'TST-001', privateKey: 'ozkey', isTest: true });
    const ozPayload: Record<string, string> = { SiteCode: 'TST-001', TransactionId: 'tx1', TransactionReference: 'ref1', Amount: '250.00', Status: 'Complete', CurrencyCode: 'ZAR', IsTest: 'true', StatusMessage: '' };
    ozPayload.Hash = ozowHashCheck([ozPayload.SiteCode!, ozPayload.TransactionId!, ozPayload.TransactionReference!, ozPayload.Amount!, ozPayload.Status!, '', '', '', '', '', ozPayload.CurrencyCode!, ozPayload.IsTest!, ozPayload.StatusMessage!], 'ozkey');
    expect(oz.parseWebhook(JSON.stringify(ozPayload), {}).type).toBe('payment.succeeded');
    expect(() => oz.parseWebhook(JSON.stringify({ ...ozPayload, Amount: '1.00' }), {})).toThrow(WebhookSignatureError);

    // Yoco (fresh Svix timestamp required; stale timestamps rejected)
    const key = Buffer.from('yoco-test-signing-key-123456').toString('base64');
    const yc = new YocoProvider({ secretKey: 'sk_test_123', webhookSecret: `whsec_${key}` });
    const raw = JSON.stringify({ id: 'evt_1', type: 'payment.succeeded', payload: { id: 'p1', amount: 15000, currency: 'ZAR', metadata: { checkoutId: 'chk_1' } } });
    const freshTs = String(Math.floor(Date.now() / 1000));
    const sig = createHmac('sha256', Buffer.from(key, 'base64')).update(`msg_1.${freshTs}.${raw}`).digest('base64');
    expect(yc.parseWebhook(raw, { 'webhook-id': 'msg_1', 'webhook-timestamp': freshTs, 'webhook-signature': `v1,${sig}` }).type).toBe('payment.succeeded');
    expect(() => yc.parseWebhook(raw, { 'webhook-id': 'msg_1', 'webhook-timestamp': freshTs, 'webhook-signature': 'v1,bad' })).toThrow(WebhookSignatureError);
    const staleTs = '1700000000';
    const staleSig = createHmac('sha256', Buffer.from(key, 'base64')).update(`msg_1.${staleTs}.${raw}`).digest('base64');
    expect(() => yc.parseWebhook(raw, { 'webhook-id': 'msg_1', 'webhook-timestamp': staleTs, 'webhook-signature': `v1,${staleSig}` })).toThrow(WebhookSignatureError);
  });

  it('8. subscriptions and team workspaces enforce seat limits', async () => {
    const plans = await a.call('GET', '/plans');
    expect(plans.status).toBe(200);
    expect(plans.data.length).toBeGreaterThanOrEqual(2);

    const team = await a.call('POST', '/teams', { token: cust, body: { name: 'Alpha Team' } });
    expect(team.status).toBe(201);
    const sub = await a.call('POST', '/subscriptions', { token: cust, body: { planId: plans.data[0].id, teamId: team.data.id, seatCount: 1 } });
    expect(sub.status).toBe(201);
    const addBlocked = await a.call('POST', `/teams/${team.data.id}/members`, { token: cust, body: { email: 'support@solucien.test', role: 'member' } });
    expect(addBlocked.status).toBe(409);
  });

  it('9, 10, 11. funnel analytics, reviews/favourites, and sales leads pipeline', async () => {
    const tpl = a.ctx.t.templates.find({ slug: 'booking-and-scheduling' });
    await a.call('POST', '/analytics/event', { body: { eventType: 'template.view', templateId: tpl.id } });
    const funnel = await a.call('GET', '/admin/analytics/funnel', { token: admin });
    expect(funnel.status).toBe(200);
    expect(funnel.data.totals.views).toBeGreaterThanOrEqual(1);

    const rev = await a.call('POST', '/templates/booking-and-scheduling/reviews', { token: cust, body: { rating: 5, title: 'Solid', body: 'Clean architecture.' } });
    expect(rev.status).toBe(200);
    const revs = await a.call('GET', '/templates/booking-and-scheduling/reviews');
    expect(revs.data.average).toBe(5);

    const fav = await a.call('POST', '/templates/booking-and-scheduling/favorite', { token: cust });
    expect(fav.data.favorited).toBe(true);

    const lead = await a.call('POST', '/leads', { body: { templateId: tpl.id, name: 'Buyer One', email: 'buyer@example.com', company: 'Buyer Co' } });
    expect(lead.status).toBe(201);
    const upd = await a.call('PATCH', `/admin/leads/${lead.data.id}`, { token: admin, body: { status: 'quoted', quotedAmountMinor: 500000 } });
    expect(upd.status).toBe(200);
    expect(upd.data.status).toBe('quoted');
  });

  it('12, 13, 14. referrals, typo/synonym search, and locale preference', async () => {
    const refMe = await a.call('GET', '/referrals/me', { token: cust });
    expect(refMe.status).toBe(200);
    expect(refMe.data.code).toMatch(/^SOL-/);

    const reg = await a.call('POST', '/auth/register', { body: { name: 'Friend', email: 'friend@example.com', password: DEMO_PASSWORD, referralCode: refMe.data.code } });
    expect(reg.status).toBe(201);
    const refAfter = await a.call('GET', '/referrals/me', { token: cust });
    expect(refAfter.data.totalInvited).toBeGreaterThanOrEqual(1);

    const storeTpl = { name: 'Storefront Commerce', summary: 'Online shop', category: 'E-commerce', tags: ['retail'], technologies: ['React'], platforms: ['Web'] };
    expect(scoreTemplateMatch(storeTpl, 'ecomerce')).toBeGreaterThan(0);
    expect(scoreTemplateMatch(storeTpl, 'shop')).toBeGreaterThan(0);

    const loc = await a.call('PATCH', '/auth/me/locale', { token: cust, body: { locale: 'af' } });
    expect(loc.status).toBe(200);
    expect(loc.data.locale).toBe('af');
    const locFr = await a.call('PATCH', '/auth/me/locale', { token: cust, body: { locale: 'fr' } });
    expect(locFr.status).toBe(200);
    expect(locFr.data.locale).toBe('fr');
    expect((await a.call('PATCH', '/auth/me/locale', { token: cust, body: { locale: 'xx' } })).status).toBe(422);
  });

  it('15, 16, 17. support tickets, help/announcements, API keys/webhooks SSRF guard, and push subs', async () => {
    expect((await a.call('GET', '/help/articles')).data.length).toBeGreaterThanOrEqual(3);
    const tkt = await a.call('POST', '/support/tickets', { token: cust, body: { subject: 'Need help', message: 'Testing support ticket flow.' } });
    expect(tkt.status).toBe(201);
    expect((await a.call('POST', `/support/tickets/${tkt.data.id}/messages`, { token: admin, body: { body: 'On it.' } })).status).toBe(200);

    const anns = await a.call('GET', '/announcements', { token: cust });
    expect(anns.data.length).toBeGreaterThanOrEqual(1);
    expect((await a.call('POST', `/announcements/${anns.data[0].id}/dismiss`, { token: cust })).status).toBe(200);

    // API key cannot escalate to admin endpoints
    const k = await a.call('POST', '/account/api-keys', { token: admin, body: { name: 'Scoped key', scopes: ['projects:read'] } });
    expect(k.status).toBe(201);
    expect((await a.call('GET', '/projects', { headers: { 'x-api-key': k.data.key } })).status).toBe(200);
    expect((await a.call('GET', '/admin/users', { headers: { 'x-api-key': k.data.key } })).status).toBe(403);

    // SSRF guard rejects loopback/metadata/private IPs
    expect(isSafeWebhookUrl('http://127.0.0.1:4000/hook')).toBe(false);
    expect(isSafeWebhookUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isSafeWebhookUrl('https://hooks.example.com/solucien')).toBe(true);
    expect((await a.call('POST', '/account/webhooks', { token: cust, body: { url: 'http://127.0.0.1/evil' } })).status).toBe(400);
    expect((await a.call('POST', '/account/webhooks', { token: cust, body: { url: 'https://hooks.example.com/solucien', events: ['project.ready'] } })).status).toBe(201);

    // Web Push subscription
    expect((await a.call('GET', '/notifications/push/vapid-key', { token: cust })).status).toBe(200);
    expect((await a.call('POST', '/notifications/push/subscribe', { token: cust, body: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p256dh_key_value_123456', auth: 'auth_val_123' } } })).status).toBe(200);
    expect((await a.call('DELETE', '/notifications/push/subscribe', { token: cust, body: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' } })).status).toBe(200);
  });
});
