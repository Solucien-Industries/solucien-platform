import type { FastifyRequest } from 'fastify';
import { generateToken, hashToken } from '@solucien/auth/server';
import { newId } from '@solucien/utils';
import type { Env } from '@solucien/config';
import type { Tables, AuthUser } from '../context';
import type { RbacService } from './rbac';
import type { SessionUser } from '@solucien/types';

export class SessionService {
  constructor(private t: Tables, private env: Env, private rbac: RbacService) {}
  create(userId: string, req: FastifyRequest | null) {
    const token = generateToken('sl');
    const created = new Date(); const expires = new Date(created.getTime() + this.env.SESSION_TTL_HOURS * 3600_000);
    this.t.sessions.insert({
      id: newId('ses'), userId, tokenHash: hashToken(token), userAgent: String(req?.headers['user-agent'] ?? '').slice(0, 200) || null, ip: req?.ip ?? null,
      createdAt: created.toISOString(), lastSeenAt: created.toISOString(), expiresAt: expires.toISOString(), revokedAt: null,
    });
    return { token, expiresAt: expires.toISOString() };
  }
  resolve(token: string): AuthUser | null {
    const s = this.t.sessions.find({ tokenHash: hashToken(token) });
    if (!s || s.revokedAt || new Date(s.expiresAt) <= new Date()) return null;
    const u = this.t.users.get(s.userId);
    if (!u) return null;
    if (Date.now() - new Date(s.lastSeenAt).getTime() > 60_000) this.t.sessions.update(s.id, { lastSeenAt: new Date().toISOString() });
    return { id: u.id, email: u.email, name: u.name, role: u.role, status: u.status, emailVerifiedAt: u.emailVerifiedAt, sessionId: s.id, permissions: this.rbac.permissionsFor(u.role) };
  }
  revoke(id: string) { this.t.sessions.update(id, { revokedAt: new Date().toISOString() }); }
  revokeAllForUser(userId: string, exceptId?: string) {
    this.t.sessions.db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id != ?').run(new Date().toISOString(), userId, exceptId ?? '');
  }
  toSessionUser(u: any): SessionUser {
    return { id: u.id, email: u.email, name: u.name, role: u.role, status: u.status, emailVerified: !!u.emailVerifiedAt,
      permissions: this.rbac.permissionsFor(u.role), avatarUrl: u.avatarUrl ?? null, createdAt: u.createdAt,
      mfaEnabled: !!u.totpEnabledAt, locale: u.locale === 'af' ? 'af' : u.locale === 'fr' ? 'fr' : 'en', referralCode: u.referralCode ?? null };
  }
}
