import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number }) => Promise<Buffer>;

const N = 16384, R = 8, P = 1, KEYLEN = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  // Always do comparable work so missing accounts are not distinguishable by timing.
  const parts = (stored ?? `scrypt$${N}$${R}$${P}$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(KEYLEN).toString('base64')}`).split('$');
  const [, n, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash!, 'base64');
  const actual = await scrypt(password, Buffer.from(salt!, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return !!stored && timingSafeEqual(actual, expected);
}

export const generateToken = (prefix = 'sl') => `${prefix}_${randomBytes(32).toString('base64url')}`;
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const hmac = (secret: string, data: string) => createHmac('sha256', secret).update(data).digest('hex');
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

// ---------- OAuth / OIDC adapters ----------
export interface OAuthProfile { id: string; email: string; emailVerified: boolean; name: string; avatarUrl?: string }
export interface OAuthProvider {
  id: string; label: string;
  isConfigured(): boolean;
  authorizeUrl(state: string, redirectUri: string, hint?: { email?: string }): string;
  exchange(code: string, redirectUri: string): Promise<OAuthProfile>;
}

export class GoogleProvider implements OAuthProvider {
  id = 'google'; label = 'Google';
  constructor(private clientId?: string, private clientSecret?: string, private fetchImpl: typeof fetch = fetch) {}
  isConfigured() { return !!this.clientId && !!this.clientSecret; }
  authorizeUrl(state: string, redirectUri: string) {
    const q = new URLSearchParams({ client_id: this.clientId!, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  }
  async exchange(code: string, redirectUri: string): Promise<OAuthProfile> {
    const tokenRes = await this.fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: this.clientId!, client_secret: this.clientSecret!, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    });
    if (!tokenRes.ok) throw new Error('Token exchange failed');
    const tok = (await tokenRes.json()) as { access_token: string };
    const infoRes = await this.fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tok.access_token}` } });
    if (!infoRes.ok) throw new Error('Profile lookup failed');
    const p = (await infoRes.json()) as { sub: string; email: string; email_verified?: boolean; name?: string; picture?: string };
    return { id: p.sub, email: p.email, emailVerified: !!p.email_verified, name: p.name || p.email.split('@')[0]!, avatarUrl: p.picture };
  }
}

/** Development/test only. "Authorises" instantly as the e-mail passed in the login hint. */
export class MockProvider implements OAuthProvider {
  id = 'mock'; label = 'Demo provider';
  constructor(private enabled: boolean) {}
  isConfigured() { return this.enabled; }
  authorizeUrl(state: string, redirectUri: string, hint?: { email?: string }) {
    const email = hint?.email || 'social.demo@example.com';
    return `${redirectUri}?${new URLSearchParams({ code: `mock:${email}`, state })}`;
  }
  async exchange(code: string): Promise<OAuthProfile> {
    const email = code.replace(/^mock:/, '');
    return { id: `mock-${email}`, email, emailVerified: true, name: email.split('@')[0]!.replace(/[._]/g, ' ') };
  }
}

/** Phone OTP is adapter-ready: implement this interface and register it in the API to enable it. */
export interface OtpProvider { id: string; sendCode(phone: string): Promise<void>; verifyCode(phone: string, code: string): Promise<boolean> }
