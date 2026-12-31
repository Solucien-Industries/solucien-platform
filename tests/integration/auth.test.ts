import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, DEMO_PASSWORD, type TestApp } from '../helpers';

let a: TestApp;
beforeAll(async () => { a = await createTestApp(); });
afterAll(() => a.close());

describe('registration, verification and sessions', () => {
  it('registers, emails a verification link, verifies and signs in', async () => {
    const reg = await a.call('POST', '/auth/register', { body: { name: 'New Person', email: 'new.person@example.com', password: 'Str0ng-passphrase' } });
    expect(reg.status).toBe(201);
    expect(reg.data.user.emailVerified).toBe(false);
    expect(JSON.stringify(reg.body)).not.toMatch(/passwordHash|scrypt/);

    const outbox = await a.call('GET', '/dev/outbox?to=new.person@example.com');
    const token = /token=(\S+)/.exec(outbox.data.find((m: any) => /Verify/.test(m.subject)).body)![1];
    expect((await a.call('POST', '/auth/verify-email', { body: { token } })).status).toBe(200);
    expect((await a.call('POST', '/auth/verify-email', { body: { token } })).status).toBe(400); // single use

    const login = await a.call('POST', '/auth/login', { body: { email: 'new.person@example.com', password: 'Str0ng-passphrase' } });
    expect(login.status).toBe(200);
    const me = await a.call('GET', '/auth/me', { token: login.data.token });
    expect(me.data.emailVerified).toBe(true);
  });

  it('rejects weak passwords and duplicate emails', async () => {
    expect((await a.call('POST', '/auth/register', { body: { name: 'X', email: 'weak@example.com', password: 'short' } })).status).toBe(422);
    expect((await a.call('POST', '/auth/register', { body: { name: 'X', email: 'customer@solucien.test', password: 'Str0ng-passphrase' } })).status).toBe(409);
  });

  it('locks an account after repeated failures without revealing whether it exists', async () => {
    const unknown = await a.call('POST', '/auth/login', { body: { email: 'nobody@example.com', password: 'whatever-123' } });
    const wrong = await a.call('POST', '/auth/login', { body: { email: 'support@solucien.test', password: 'wrong-pass-123' } });
    expect(unknown.error.message).toBe(wrong.error.message);
    for (let i = 0; i < 4; i++) await a.call('POST', '/auth/login', { body: { email: 'support@solucien.test', password: 'wrong-pass-123' } });
    const locked = await a.call('POST', '/auth/login', { body: { email: 'support@solucien.test', password: DEMO_PASSWORD } });
    expect(locked.status).toBe(429); expect(locked.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('password reset revokes existing sessions', async () => {
    const old = a.tokenFor('reviewer@solucien.test');
    expect((await a.call('GET', '/auth/me', { token: old })).status).toBe(200);
    expect((await a.call('POST', '/auth/forgot-password', { body: { email: 'reviewer@solucien.test' } })).status).toBe(200);
    expect((await a.call('POST', '/auth/forgot-password', { body: { email: 'ghost@example.com' } })).status).toBe(200); // no enumeration
    const mail = (await a.call('GET', '/dev/outbox?to=reviewer@solucien.test')).data.find((m: any) => /Reset/.test(m.subject));
    const token = /token=(\S+)/.exec(mail.body)![1];
    expect((await a.call('POST', '/auth/reset-password', { body: { token, password: 'Brand-new-pass-77' } })).status).toBe(200);
    expect((await a.call('GET', '/auth/me', { token: old })).status).toBe(401);
    expect((await a.call('POST', '/auth/login', { body: { email: 'reviewer@solucien.test', password: 'Brand-new-pass-77' } })).status).toBe(200);
  });

  it('logout invalidates the token and sessions can be listed and revoked', async () => {
    const t1 = a.tokenFor('customer@solucien.test'); const t2 = a.tokenFor('customer@solucien.test');
    const list = await a.call('GET', '/auth/sessions', { token: t1 });
    expect(list.data.length).toBeGreaterThanOrEqual(2);
    const other = list.data.find((s: any) => !s.current);
    expect((await a.call('DELETE', `/auth/sessions/${other.id}`, { token: t1 })).status).toBe(200);
    expect((await a.call('POST', '/auth/logout', { token: t1 })).status).toBe(200);
    expect((await a.call('GET', '/auth/me', { token: t1 })).status).toBe(401);
    void t2;
  });

  it('suspended users cannot sign in or use existing sessions', async () => {
    const admin = a.tokenFor('admin@solucien.test'); const victim = a.tokenFor('editor@solucien.test');
    const id = a.ctx.t.users.find({ email: 'editor@solucien.test' }).id;
    expect((await a.call('PATCH', `/admin/users/${id}`, { token: admin, body: { status: 'suspended' } })).status).toBe(200);
    expect((await a.call('GET', '/auth/me', { token: victim })).status).toBe(401);
    const login = await a.call('POST', '/auth/login', { body: { email: 'editor@solucien.test', password: DEMO_PASSWORD } });
    expect(login.status).toBe(403); expect(login.error.code).toBe('ACCOUNT_SUSPENDED');
  });
});

describe('social sign-in (mock provider)', () => {
  it('completes the full state-bound authorisation-code flow and creates an account', async () => {
    const start = await a.call('GET', `/auth/oauth/mock/start?returnTo=${encodeURIComponent('http://localhost:5173/auth/callback')}&email=social.user@example.com`);
    expect(start.status).toBe(302);
    const cookie = String(start.headers['set-cookie']).split(';')[0]!;
    const cb = new URL(start.headers.location as string);
    const done = await a.call('GET', cb.pathname + cb.search, { headers: { cookie } });
    expect(done.status).toBe(302);
    const code = new URL(done.headers.location as string).searchParams.get('code')!;
    const ex = await a.call('POST', '/auth/oauth/exchange', { body: { code } });
    expect(ex.status).toBe(200); expect(ex.data.user.email).toBe('social.user@example.com'); expect(ex.data.user.emailVerified).toBe(true);
    expect((await a.call('POST', '/auth/oauth/exchange', { body: { code } })).status).toBe(400); // one-time code
  });
  it('rejects a callback whose state is not bound to the browser (login CSRF)', async () => {
    const start = await a.call('GET', `/auth/oauth/mock/start?returnTo=${encodeURIComponent('http://localhost:5173/auth/callback')}`);
    const cb = new URL(start.headers.location as string);
    const res = await a.call('GET', cb.pathname + cb.search); // no cookie
    expect(res.status).toBe(400);
  });
  it('refuses to redirect to non-allowlisted origins', async () => {
    expect((await a.call('GET', `/auth/oauth/mock/start?returnTo=${encodeURIComponent('https://evil.example/steal')}`)).status).toBe(400);
  });
  it('links to an existing account only because the provider verified the email', async () => {
    const start = await a.call('GET', `/auth/oauth/mock/start?returnTo=${encodeURIComponent('http://localhost:5173/auth/callback')}&email=customer@solucien.test`);
    const cookie = String(start.headers['set-cookie']).split(';')[0]!; const cb = new URL(start.headers.location as string);
    const done = await a.call('GET', cb.pathname + cb.search, { headers: { cookie } });
    expect(done.status).toBe(302); // the mock provider asserts a verified email, so linking is permitted
    expect(new URL(done.headers.location as string).searchParams.get('code')).toBeTruthy();
  });
});
