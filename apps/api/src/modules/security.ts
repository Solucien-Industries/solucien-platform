import { z } from 'zod';
import { hashToken, verifyPassword } from '@solucien/auth/server';
import { fromRows, now } from '@solucien/database';
import type { MfaSetupResult, MfaStatus } from '@solucien/types';
import { Routes, HttpError, badRequest, notFound } from '../http';
import type { AppContext } from '../context';
import { buildOtpauthUri, consumeRecoveryCode, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, verifyTotp } from '../services/totp';
import { decryptString, encryptString } from '../services/webhooks';

const MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;

export function securityRoutes(c: AppContext): Routes {
  const r = new Routes();
  const Users = c.t.users;

  // ========== 2FA / TOTP (staff & customers) ==========
  r.add({
    method: 'GET', path: '/auth/mfa', summary: 'Two-factor authentication status', tag: 'Auth',
    handler: ({ user }): MfaStatus => {
      const u = Users.get(user.id);
      const hashes: string[] = Array.isArray(u?.totpRecoveryHashes) ? u.totpRecoveryHashes : [];
      return {
        enabled: !!u?.totpEnabledAt,
        enabledAt: u?.totpEnabledAt ?? null,
        recoveryCodesRemaining: hashes.length,
        requiredForStaff: c.env.REQUIRE_STAFF_MFA && (user.permissions.includes('admin.access') || user.permissions.includes('*')),
      };
    },
  });

  r.add({
    method: 'POST', path: '/auth/mfa/setup', summary: 'Begin TOTP authenticator enrollment', tag: 'Auth',
    rateLimit: { max: 10, timeWindow: '1 minute' },
    handler: ({ user, req }): MfaSetupResult => {
      const u = Users.get(user.id);
      if (u?.totpEnabledAt) throw new HttpError(409, 'MFA_ALREADY_ENABLED', 'Two-factor sign-in is already enabled. Disable it first to rotate.');
      const secret = generateTotpSecret();
      const issuer = c.settings.brand().name || 'Solucien';
      Users.update(user.id, { totpSecretEnc: encryptString(secret, c.env.SECRETS_ENCRYPTION_KEY), updatedAt: now() });
      c.audit.record(user, req, { action: 'auth.mfa_setup_started', entityType: 'user', entityId: user.id });
      return { secret, otpauthUri: buildOtpauthUri(secret, user.email, issuer), issuer, account: user.email };
    },
  });

  r.add({
    method: 'POST', path: '/auth/mfa/enable', summary: 'Confirm TOTP enrollment and issue recovery codes', tag: 'Auth',
    rateLimit: { max: 10, timeWindow: '1 minute' },
    body: z.object({ code: z.string().trim().min(6).max(12) }),
    handler: ({ user, body, req }) => {
      const u = Users.get(user.id);
      if (!u?.totpSecretEnc) throw badRequest('Start two-factor setup before verifying a code.');
      const secret = decryptString(u.totpSecretEnc, c.env.SECRETS_ENCRYPTION_KEY);
      if (!verifyTotp(secret, body.code)) throw new HttpError(400, 'INVALID_MFA_CODE', 'That verification code is incorrect or expired.');
      const recoveryCodes = generateRecoveryCodes(8);
      const hashes = recoveryCodes.map(hashRecoveryCode);
      Users.update(user.id, { totpEnabledAt: now(), totpRecoveryHashesJson: JSON.stringify(hashes), updatedAt: now() });
      c.audit.record(user, req, { action: 'auth.mfa_enabled', entityType: 'user', entityId: user.id });
      return { enabled: true, recoveryCodes };
    },
  });

  r.add({
    method: 'POST', path: '/auth/mfa/disable', summary: 'Disable two-factor sign-in (requires password or current code)', tag: 'Auth',
    rateLimit: { max: 10, timeWindow: '1 minute' },
    body: z.object({ password: z.string().max(200).optional(), code: z.string().max(20).optional() }),
    handler: async ({ user, body, req }) => {
      const u = Users.get(user.id);
      if (!u?.totpEnabledAt || !u.totpSecretEnc) return { enabled: false };
      let verified = false;
      if (body.password && u.passwordHash) verified = await verifyPassword(body.password, u.passwordHash);
      if (!verified && body.code) {
        const secret = decryptString(u.totpSecretEnc, c.env.SECRETS_ENCRYPTION_KEY);
        verified = verifyTotp(secret, body.code);
      }
      if (!verified) throw new HttpError(403, 'INVALID_CREDENTIALS', 'Provide your password or a valid authenticator code to disable 2FA.');
      Users.update(user.id, { totpEnabledAt: null, totpSecretEnc: null, totpRecoveryHashesJson: null, updatedAt: now() });
      c.audit.record(user, req, { action: 'auth.mfa_disabled', entityType: 'user', entityId: user.id });
      return { enabled: false };
    },
  });

  r.add({
    method: 'POST', path: '/auth/mfa/verify', summary: 'Complete login with a 6-digit TOTP code or recovery code', tag: 'Auth',
    auth: 'public', rateLimit: { max: 10, timeWindow: '1 minute' },
    body: z.object({ challengeToken: z.string().min(10).max(200), code: z.string().trim().min(6).max(20) }),
    handler: ({ body, req }) => {
      const row = c.t.authTokens.find({ tokenHash: hashToken(body.challengeToken) });
      if (!row || row.type !== 'mfa_challenge' || row.usedAt || new Date(row.expiresAt) <= new Date()) {
        throw new HttpError(400, 'MFA_CHALLENGE_INVALID', 'Your sign-in challenge expired. Please sign in again.');
      }
      const u = Users.get(row.userId);
      if (!u || u.status === 'suspended' || !u.totpEnabledAt || !u.totpSecretEnc) {
        throw new HttpError(401, 'INVALID_CREDENTIALS', 'Unable to complete verification.');
      }
      if (u.lockedUntil && new Date(u.lockedUntil) > new Date()) {
        throw new HttpError(429, 'ACCOUNT_LOCKED', 'Too many failed attempts. Try again shortly.');
      }
      const secret = decryptString(u.totpSecretEnc, c.env.SECRETS_ENCRYPTION_KEY);
      let ok = verifyTotp(secret, body.code);
      let usedRecovery = false;
      if (!ok && Array.isArray(u.totpRecoveryHashes)) {
        const remaining = consumeRecoveryCode(u.totpRecoveryHashes, body.code);
        if (remaining) {
          ok = true;
          usedRecovery = true;
          Users.update(u.id, { totpRecoveryHashesJson: JSON.stringify(remaining), updatedAt: now() });
        }
      }
      if (!ok) {
        const fails = (u.failedLogins ?? 0) + 1;
        Users.update(u.id, fails >= MAX_FAILS ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS).toISOString() } : { failedLogins: fails });
        throw new HttpError(401, 'INVALID_MFA_CODE', 'Invalid verification or recovery code.');
      }
      c.t.authTokens.update(row.id, { usedAt: now() });
      Users.update(u.id, { failedLogins: 0, lockedUntil: null, lastLoginAt: now() });
      c.audit.record(u, req, { action: usedRecovery ? 'auth.mfa_recovery_used' : 'auth.mfa_verified', entityType: 'user', entityId: u.id });
      const s = c.sessions.create(u.id, req);
      return { ...s, user: c.sessions.toSessionUser(Users.get(u.id)) };
    },
  });

  // ========== Locale preference (en / af / fr) ==========
  r.add({
    method: 'PATCH', path: '/auth/me/locale', summary: 'Update display language preference', tag: 'Auth',
    body: z.object({ locale: z.enum(['en', 'af', 'fr']) }),
    handler: ({ user, body }) => {
      Users.update(user.id, { locale: body.locale, updatedAt: now() });
      return { locale: body.locale };
    },
  });

  // ========== POPIA Data Export & Account Deletion ==========
  r.add({
    method: 'GET', path: '/auth/me/export', summary: 'Export personal account data (POPIA data portability)', tag: 'Auth',
    rateLimit: { max: 5, timeWindow: '1 minute' },
    handler: ({ user, req }) => {
      const u = Users.get(user.id);
      if (!u) throw notFound('User');
      const exportDoc = {
        exportedAt: now(),
        format: 'solucien-popia-export/v1',
        profile: {
          id: u.id, email: u.email, name: u.name, role: u.role, status: u.status,
          emailVerifiedAt: u.emailVerifiedAt, locale: u.locale ?? 'en', referralCode: u.referralCode ?? null,
          mfaEnabled: !!u.totpEnabledAt, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt,
        },
        sessions: fromRows(c.db.prepare('SELECT id, user_agent, ip, created_at, last_seen_at, revoked_at FROM sessions WHERE user_id = ?').all(user.id)),
        projects: fromRows(c.db.prepare('SELECT id, name, template_id, version_label, status, repo_full_name, github_username, config_json, created_at FROM projects WHERE owner_id = ?').all(user.id)),
        orders: fromRows(c.db.prepare('SELECT id, currency, subtotal_minor, discount_minor, total_minor, status, receipt_number, created_at FROM orders WHERE user_id = ?').all(user.id)),
        transactions: fromRows(c.db.prepare('SELECT id, order_id, provider, method, amount_minor, currency, status, refunded_minor, created_at FROM transactions WHERE user_id = ?').all(user.id)),
        notifications: fromRows(c.db.prepare('SELECT id, type, title, body, read_at, created_at FROM notifications WHERE user_id = ?').all(user.id)),
        reviews: fromRows(c.db.prepare('SELECT id, template_id, rating, title, body, created_at FROM template_public_reviews WHERE user_id = ?').all(user.id)),
        favorites: fromRows(c.db.prepare('SELECT template_id, created_at FROM template_favorites WHERE user_id = ?').all(user.id)),
        supportTickets: fromRows(c.db.prepare('SELECT id, subject, category, priority, status, created_at FROM support_tickets WHERE user_id = ?').all(user.id)),
        referrals: fromRows(c.db.prepare('SELECT id, code, status, reward_minor, currency, created_at, rewarded_at FROM referrals WHERE referrer_id = ?').all(user.id)),
      };
      c.audit.record(user, req, { action: 'auth.data_exported', entityType: 'user', entityId: user.id });
      return exportDoc;
    },
  });

  r.add({
    method: 'POST', path: '/auth/me/delete', summary: 'Delete and anonymise account (POPIA right to erasure)', tag: 'Auth',
    rateLimit: { max: 5, timeWindow: '1 minute' },
    body: z.object({ confirm: z.literal('DELETE'), password: z.string().max(200).optional() }),
    handler: async ({ user, body, req }) => {
      const u = Users.get(user.id);
      if (!u) throw notFound('User');
      if (u.role === 'super_admin') throw new HttpError(403, 'CANNOT_DELETE_SUPER_ADMIN', 'Transfer super admin ownership before deleting this account.');
      if (u.passwordHash && !(await verifyPassword(body.password ?? '', u.passwordHash))) {
        throw new HttpError(403, 'INVALID_CREDENTIALS', 'Your password is required to delete your account.');
      }
      const deletedEmail = `deleted+${u.id}@deleted.invalid`;
      const ts = now();
      c.db.transaction(() => {
        Users.update(u.id, {
          email: deletedEmail, name: 'Deleted user', passwordHash: null, avatarUrl: null,
          totpSecretEnc: null, totpEnabledAt: null, totpRecoveryHashesJson: null, referralCode: null,
          status: 'suspended', deletedAt: ts, updatedAt: ts,
        });
        c.sessions.revokeAllForUser(u.id);
        c.db.prepare('DELETE FROM oauth_accounts WHERE user_id = ?').run(u.id);
        c.db.prepare('DELETE FROM auth_tokens WHERE user_id = ?').run(u.id);
        c.db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(u.id);
        c.db.prepare('DELETE FROM template_favorites WHERE user_id = ?').run(u.id);
        c.db.prepare('DELETE FROM project_members WHERE user_id = ?').run(u.id);
        c.db.prepare('DELETE FROM team_members WHERE user_id = ?').run(u.id);
        c.db.prepare('UPDATE api_keys SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(ts, u.id);
        c.db.prepare('UPDATE outbound_webhooks SET active = 0 WHERE user_id = ?').run(u.id);
      })();
      c.audit.record({ id: u.id, email: deletedEmail }, req, { action: 'auth.account_deleted', entityType: 'user', entityId: u.id, meta: { reason: 'popia_erasure_request' } });
      return { ok: true, deletedAt: ts };
    },
  });

  return r;
}
