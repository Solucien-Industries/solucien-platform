import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0; let value = 0; let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += BASE32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  let bits = 0; let value = 0; const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx < 0) throw new Error('Invalid base32 character');
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
}

/** Generate a 160-bit RFC 6238 TOTP shared secret (base32). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** Generate the otpauth:// URI for authenticator apps (1Password, Google/Microsoft Authenticator, Authy). */
export function buildOtpauthUri(secret: string, account: string, issuer = 'Solucien'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** Compute a 6-digit RFC 6238 TOTP code for a given counter step. */
export function totpAt(secret: string, counter: number): string {
  const key = base32Decode(secret);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const bin = ((hmac[offset]! & 0x7f) << 24) | ((hmac[offset + 1]! & 0xff) << 16) | ((hmac[offset + 2]! & 0xff) << 8) | (hmac[offset + 3]! & 0xff);
  return String(bin % 1_000_000).padStart(6, '0');
}

/** Verify a 6-digit TOTP token with ±window step tolerance using constant-time comparison. */
export function verifyTotp(secret: string, code: string, nowMs = Date.now(), window = 1): boolean {
  const normalized = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  const step = Math.floor(nowMs / 30_000);
  const given = Buffer.from(normalized);
  for (let delta = -window; delta <= window; delta++) {
    const candidate = Buffer.from(totpAt(secret, step + delta));
    if (candidate.length === given.length && timingSafeEqual(candidate, given)) return true;
  }
  return false;
}

/** Generate single-use backup recovery codes (shown once at enrollment). */
export function generateRecoveryCodes(count = 8): string[] {
  return Array.from({ length: count }, () => {
    const raw = randomBytes(5).toString('hex').toUpperCase();
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

export function hashRecoveryCode(code: string): string {
  return createHash('sha256').update(code.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');
}

/** Returns remaining hashes if a code matched, or null otherwise. */
export function consumeRecoveryCode(hashes: string[], code: string): string[] | null {
  const target = Buffer.from(hashRecoveryCode(code), 'hex');
  const idx = hashes.findIndex((h) => {
    const b = Buffer.from(h, 'hex');
    return b.length === target.length && timingSafeEqual(b, target);
  });
  if (idx < 0) return null;
  return hashes.filter((_, i) => i !== idx);
}
