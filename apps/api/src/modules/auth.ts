import { z } from 'zod';
import { hashPassword, verifyPassword, generateToken, hashToken, safeEqual } from '@solucien/auth/server';
import { passwordProblem } from '@solucien/auth';
import { hasPermission } from '@solucien/permissions';
import { now } from '@solucien/database';
import { newId } from '@solucien/utils';
import type { PublicConfig } from '@solucien/config';
import { Routes, HttpError, badRequest, conflict, forbidden, notFound, unauthorized, created } from '../http';
import type { AppContext } from '../context';
import { ensureReferralCode } from './growth';

const email = z.string().trim().toLowerCase().email().max(200);
const password = z.string().min(1).max(200).superRefine((v, ctx) => { const p = passwordProblem(v); if (p) ctx.addIssue({ code: 'custom', message: p }); });
const MAX_FAILS = 5; const LOCK_MS = 15 * 60_000;

export function authRoutes(c: AppContext): Routes {
  const r = new Routes();
  const Users = c.t.users;

  function issueToken(userId: string | null, type: string, ttlMs: number, meta?: unknown) {
    const raw = generateToken(type.slice(0, 3));
    c.t.authTokens.insert({ id: newId('tok'), userId, type, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + ttlMs).toISOString(), usedAt: null, meta: meta ?? null, createdAt: now() });
    return raw;
  }
  function consumeToken(raw: string, type: string) {
    const row = c.t.authTokens.find({ tokenHash: hashToken(raw) });
    if (!row || row.type !== type || row.usedAt || new Date(row.expiresAt) <= new Date()) throw new HttpError(400, 'TOKEN_INVALID', 'This link is invalid or has expired.');
    c.t.authTokens.update(row.id, { usedAt: now() });
    return row;
  }
  async function sendVerification(u: any) {
    const raw = issueToken(u.id, 'verify_email', 24 * 3600_000);
    await c.mail.send(u.email, 'verify_email', { name: u.name, link: `${c.env.WEB_URL}/verify-email?token=${raw}` }, { critical: true });
  }
  const authResult = (u: any, req: any) => { const s = c.sessions.create(u.id, req); return { ...s, user: c.sessions.toSessionUser(u) }; };
  const allowedOrigins = () => new Set([c.env.WEB_URL, c.env.ADMIN_URL, ...c.env.CORS_ORIGINS.split(',')].map((u) => { try { return new URL(u.trim()).origin; } catch { return ''; } }).filter(Boolean));
  const safeReturn = (u: string) => { try { return allowedOrigins().has(new URL(u).origin) ? u : null; } catch { return null; } };

  // ---------- public config ----------
  r.add({ method: 'GET', path: '/config/public', summary: 'Public, non-secret platform configuration', tag: 'Config', auth: 'public', handler: (): PublicConfig => {
    const modules = c.settings.modules();
    const methods: Array<{ id: string; label: string; enabled: boolean; implemented: boolean }> = c.settings.authMethodList().map((m) => {
      const prov = c.oauth.find((p) => p.id === m.id);
      const available = m.id === 'password' ? true : !!prov?.isConfigured() && modules.socialLogin;
      return { ...m, enabled: m.enabled && m.implemented && available };
    });
    if (c.oauth.find((p) => p.id === 'mock')?.isConfigured()) methods.push({ id: 'mock', label: 'Demo provider', enabled: modules.socialLogin, implemented: true });
    return { brand: c.settings.brand(), modules, authMethods: methods as any, regional: c.settings.regional(), categories: c.settings.categories(), environment: c.env.NODE_ENV, provisioningMode: c.provisioner.mode, sourceOrg: c.env.TEMPLATE_SOURCE_ORG, paymentsSandbox: c.settings.payments().providers.some((p) => p.id === 'sandbox' && p.enabled) };
  } });

  // ---------- register / login ----------
  r.add({ method: 'POST', path: '/auth/register', summary: 'Create a customer account', tag: 'Auth', auth: 'public', rateLimit: { max: 10, timeWindow: '1 minute' },
    body: z.object({ name: z.string().trim().min(1).max(80), email, password, referralCode: z.string().trim().max(32).optional() }), handler: async ({ body, req }) => {
      if (Users.find({ email: body.email })) throw conflict('An account with this email already exists. Try signing in.', 'EMAIL_TAKEN');
      const id = newId('usr');
      Users.insert({ id, email: body.email, name: body.name, passwordHash: await hashPassword(body.password), role: 'user', status: 'active', failedLogins: 0, createdAt: now(), updatedAt: now() });
      ensureReferralCode(c, id);
      if (body.referralCode) {
        const referrer = c.db.prepare("SELECT id FROM users WHERE referral_code = ? AND status = 'active'").get(body.referralCode.toUpperCase()) as { id: string } | undefined;
        if (referrer && referrer.id !== id) {
          c.db.prepare('INSERT OR IGNORE INTO referrals (id, referrer_id, referred_user_id, code, status, reward_minor, currency, created_at) VALUES (?,?,?,?,?,0,?,?)')
            .run(newId('ref'), referrer.id, id, body.referralCode.toUpperCase(), 'pending', c.settings.regional().defaultCurrency, now());
        }
      }
      const u = Users.get(id);
      c.audit.record({ id, email: body.email }, req, { action: 'auth.registered', entityType: 'user', entityId: id });
      await sendVerification(u);
      await c.notify.notify(id, { type: 'welcome', title: `Welcome to ${c.settings.brand().name}`, body: 'Browse the marketplace to start your first project.', link: '/' });
      return created(authResult(u, req));
    } });

  r.add({ method: 'POST', path: '/auth/login', summary: 'Sign in with email and password', tag: 'Auth', auth: 'public', rateLimit: { max: 10, timeWindow: '1 minute' }, body: z.object({ email, password: z.string().min(1).max(200) }), handler: async ({ body, req }) => {
    const u = Users.find({ email: body.email });
    if (u?.lockedUntil && new Date(u.lockedUntil) > new Date()) throw new HttpError(429, 'ACCOUNT_LOCKED', 'Too many failed attempts. Try again in a few minutes or reset your password.');
    const ok = await verifyPassword(body.password, u?.passwordHash);
    if (!u || !ok) {
      if (u) { const fails = u.failedLogins + 1; Users.update(u.id, fails >= MAX_FAILS ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS).toISOString() } : { failedLogins: fails }); }
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }
    if (u.status === 'suspended') throw new HttpError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended. Contact support.');
    if (u.totpEnabledAt) {
      Users.update(u.id, { failedLogins: 0, lockedUntil: null });
      const challengeToken = issueToken(u.id, 'mfa_challenge', 5 * 60_000);
      return { mfaRequired: true as const, challengeToken, user: { email: u.email, name: u.name } };
    }
    const rolePerms = c.rbac.permissionsFor(u.role);
    const privilegedStaff = rolePerms.includes('*') || rolePerms.includes('payment.refund') || rolePerms.includes('config.manage');
    if (c.env.REQUIRE_STAFF_MFA && privilegedStaff) {
      c.audit.record(u, req, { action: 'auth.mfa_required_blocked', entityType: 'user', entityId: u.id });
      throw new HttpError(403, 'MFA_SETUP_REQUIRED', 'Two-factor authentication is required for privileged staff accounts.');
    }
    Users.update(u.id, { failedLogins: 0, lockedUntil: null, lastLoginAt: now() });
    if (rolePerms.includes('admin.access') || rolePerms.includes('*')) c.audit.record(u, req, { action: 'auth.login', entityType: 'user', entityId: u.id });
    return authResult(Users.get(u.id), req);
  } });

  r.add({ method: 'POST', path: '/auth/logout', summary: 'Revoke the current session', tag: 'Auth', handler: ({ user }) => { c.sessions.revoke(user.sessionId); return { ok: true }; } });
  r.add({ method: 'GET', path: '/auth/me', summary: 'Current user and permissions', tag: 'Auth', handler: ({ user }) => c.sessions.toSessionUser(Users.get(user.id)) });
  r.add({ method: 'PATCH', path: '/auth/me', summary: 'Update profile', tag: 'Auth', body: z.object({ name: z.string().trim().min(1).max(80) }), handler: ({ user, body }) => { Users.update(user.id, { name: body.name, updatedAt: now() }); return c.sessions.toSessionUser(Users.get(user.id)); } });

  // ---------- email verification / password reset ----------
  r.add({ method: 'POST', path: '/auth/verify-email', summary: 'Confirm email address', tag: 'Auth', auth: 'public', body: z.object({ token: z.string().min(10).max(200) }), handler: ({ body }) => {
    const t = consumeToken(body.token, 'verify_email'); Users.update(t.userId, { emailVerifiedAt: now(), updatedAt: now() }); return { ok: true };
  } });
  r.add({ method: 'POST', path: '/auth/resend-verification', summary: 'Send a new verification email', tag: 'Auth', rateLimit: { max: 3, timeWindow: '1 minute' }, handler: async ({ user }) => {
    const u = Users.get(user.id); if (!u.emailVerifiedAt) await sendVerification(u); return { ok: true };
  } });
  r.add({ method: 'POST', path: '/auth/forgot-password', summary: 'Request a password reset email', tag: 'Auth', auth: 'public', rateLimit: { max: 5, timeWindow: '1 minute' }, body: z.object({ email }), handler: async ({ body }) => {
    const u = Users.find({ email: body.email });
    if (u && u.status === 'active') { const raw = issueToken(u.id, 'reset_password', 3600_000); await c.mail.send(u.email, 'reset_password', { name: u.name, link: `${c.env.WEB_URL}/reset-password?token=${raw}` }, { critical: true }); }
    return { ok: true }; // identical response whether or not the account exists
  } });
  r.add({ method: 'POST', path: '/auth/reset-password', summary: 'Set a new password using a reset token', tag: 'Auth', auth: 'public', rateLimit: { max: 10, timeWindow: '1 minute' }, body: z.object({ token: z.string().min(10).max(200), password }), handler: async ({ body, req }) => {
    const t = consumeToken(body.token, 'reset_password');
    Users.update(t.userId, { passwordHash: await hashPassword(body.password), failedLogins: 0, lockedUntil: null, updatedAt: now() });
    c.sessions.revokeAllForUser(t.userId);
    c.audit.record({ id: t.userId, email: Users.get(t.userId)?.email ?? '' }, req, { action: 'auth.password_reset', entityType: 'user', entityId: t.userId });
    return { ok: true };
  } });
  r.add({ method: 'POST', path: '/auth/change-password', summary: 'Change password (signs out other sessions)', tag: 'Auth', rateLimit: { max: 10, timeWindow: '1 minute' }, body: z.object({ currentPassword: z.string().max(200), newPassword: password }), handler: async ({ user, body, req }) => {
    const u = Users.get(user.id);
    if (!(await verifyPassword(body.currentPassword, u.passwordHash))) throw new HttpError(403, 'INVALID_CREDENTIALS', 'Your current password is incorrect.');
    Users.update(u.id, { passwordHash: await hashPassword(body.newPassword), updatedAt: now() });
    c.sessions.revokeAllForUser(u.id, user.sessionId);
    c.audit.record(user, req, { action: 'auth.password_changed', entityType: 'user', entityId: u.id });
    return { ok: true };
  } });

  // ---------- sessions ----------
  r.add({ method: 'GET', path: '/auth/sessions', summary: 'Active sessions for the current user', tag: 'Auth', handler: ({ user }) =>
    (c.db.prepare('SELECT id, user_agent, ip, created_at, last_seen_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC').all(user.id, now()) as any[])
      .map((s) => ({ id: s.id, userAgent: s.user_agent, ip: s.ip, createdAt: s.created_at, lastSeenAt: s.last_seen_at, current: s.id === user.sessionId })) });
  r.add({ method: 'DELETE', path: '/auth/sessions/:id', summary: 'Revoke one of your sessions', tag: 'Auth', params: z.object({ id: z.string() }), handler: ({ user, params }) => {
    const s = c.t.sessions.get(params.id); if (!s || s.userId !== user.id) throw notFound('Session'); c.sessions.revoke(s.id); return { ok: true };
  } });

  // ---------- OAuth / social ----------
  const providerParam = z.object({ provider: z.string() });
  const provider = (id: string) => {
    const p = c.oauth.find((x) => x.id === id);
    const enabled = id === 'mock' ? !!p?.isConfigured() : !!p?.isConfigured() && c.settings.auth()[id];
    if (!p || !enabled || !c.settings.moduleEnabled('socialLogin')) throw new HttpError(404, 'PROVIDER_UNAVAILABLE', 'This sign-in method is not available.');
    return p;
  };
  const redirectUri = (id: string) => `${c.env.API_URL}/api/v1/auth/oauth/${id}/callback`;

  r.add({ method: 'GET', path: '/auth/oauth/:provider/start', summary: 'Begin social sign-in (browser redirect)', tag: 'Auth', auth: 'public', raw: true, params: providerParam,
    query: z.object({ returnTo: z.string().url(), email: z.string().email().optional() }), handler: ({ params, query, reply }) => {
      const p = provider(params.provider);
      const returnTo = safeReturn(query.returnTo); if (!returnTo) throw badRequest('returnTo is not an allowed origin');
      const state = generateToken('st');
      c.t.authTokens.insert({ id: newId('tok'), userId: null, type: 'oauth_state', tokenHash: hashToken(state), expiresAt: new Date(Date.now() + 600_000).toISOString(), usedAt: null, meta: { returnTo }, createdAt: now() });
      reply.setCookie('sl_oauth', state, { httpOnly: true, sameSite: 'lax', secure: c.env.NODE_ENV === 'production', path: '/api/v1/auth/oauth', maxAge: 600 });
      return reply.redirect(p.authorizeUrl(state, redirectUri(p.id), { email: query.email }));
    } });

  r.add({ method: 'GET', path: '/auth/oauth/:provider/callback', summary: 'Social sign-in callback', tag: 'Auth', auth: 'public', raw: true, params: providerParam,
    query: z.object({ code: z.string().optional(), state: z.string().optional(), error: z.string().optional() }), handler: async ({ params, query, req, reply }) => {
      const p = provider(params.provider);
      const cookie = (req as any).cookies?.sl_oauth as string | undefined;
      reply.clearCookie('sl_oauth', { path: '/api/v1/auth/oauth' });
      if (!query.state || !cookie || !safeEqual(cookie, query.state)) throw new HttpError(400, 'STATE_MISMATCH', 'Sign-in could not be verified. Please start again.');
      const st = consumeToken(query.state, 'oauth_state');
      const returnTo = (st.meta as { returnTo: string }).returnTo;
      const back = (q: Record<string, string>) => {
        const u = new URL(returnTo);
        for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
        return reply.redirect(u.toString());
      };
      if (query.error || !query.code) return back({ error: 'cancelled' });
      try {
        const prof = await p.exchange(query.code, redirectUri(p.id));
        const link = c.t.oauthAccounts.find({ provider: p.id, providerUserId: prof.id });
        let user = link ? Users.get(link.userId) : undefined;
        if (!user) {
          const existing = Users.find({ email: prof.email.toLowerCase() });
          if (existing && !prof.emailVerified) return back({ error: 'unverified_email' }); // never link on an unverified provider email
          if (existing) user = existing;
          else { const id = newId('usr'); Users.insert({ id, email: prof.email.toLowerCase(), name: prof.name, role: 'user', status: 'active', emailVerifiedAt: prof.emailVerified ? now() : null, avatarUrl: prof.avatarUrl ?? null, failedLogins: 0, createdAt: now(), updatedAt: now() }); user = Users.get(id); }
          c.t.oauthAccounts.insert({ id: newId('oau'), userId: user.id, provider: p.id, providerUserId: prof.id, email: prof.email, createdAt: now() });
          if (!user.emailVerifiedAt && prof.emailVerified) Users.update(user.id, { emailVerifiedAt: now() });
        }
        if (user.status === 'suspended') return back({ error: 'suspended' });
        Users.update(user.id, { lastLoginAt: now() });
        c.audit.record(user, req, { action: 'auth.social_login', entityType: 'user', entityId: user.id, meta: { provider: p.id } });
        return back({ code: issueToken(user.id, 'oauth_code', 60_000) });
      } catch (e) { c.log.error({ err: (e as Error).message }, 'oauth callback failed'); return back({ error: 'failed' }); }
    } });

  r.add({ method: 'POST', path: '/auth/oauth/exchange', summary: 'Exchange a one-time sign-in code for a session', tag: 'Auth', auth: 'public', rateLimit: { max: 20, timeWindow: '1 minute' }, body: z.object({ code: z.string().min(10).max(200) }), handler: ({ body, req }) => {
    const t = consumeToken(body.code, 'oauth_code'); const u = Users.get(t.userId);
    if (!u || u.status === 'suspended') throw forbidden('This account cannot sign in.');
    return authResult(u, req);
  } });

  // ---------- dev helper (never registered in production) ----------
  if (c.env.NODE_ENV !== 'production') {
    r.add({ method: 'GET', path: '/dev/outbox', summary: 'DEV ONLY: recent outbound emails', tag: 'Dev', auth: 'public', query: z.object({ to: z.string().email() }), handler: ({ query }) =>
      c.db.prepare('SELECT subject, body, created_at FROM emails WHERE to_address = ? ORDER BY created_at DESC, rowid DESC LIMIT 10').all(query.to) });
  }
  void unauthorized; void hasPermission;
  return r;
}
