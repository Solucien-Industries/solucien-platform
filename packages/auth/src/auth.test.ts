import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword, hashToken, generateToken, MockProvider } from './server';
import { passwordProblem } from './index';

describe('auth primitives', () => {
  it('hashes and verifies passwords', async () => {
    const h = await hashPassword('Correct-horse-9');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('Correct-horse-9', h)).toBe(true);
    expect(await verifyPassword('wrong-password-1', h)).toBe(false);
    expect(await verifyPassword('anything', null)).toBe(false);
  });
  it('stores only token hashes', () => { const t = generateToken(); expect(hashToken(t)).not.toContain(t); expect(hashToken(t)).toHaveLength(64); });
  it('enforces the password rule', () => { expect(passwordProblem('short1')).toBeTruthy(); expect(passwordProblem('LongEnough123')).toBeNull(); });
  it('mock provider round-trips', async () => {
    const p = new MockProvider(true);
    const url = new URL(p.authorizeUrl('st', 'http://x/cb', { email: 'a@b.co' }));
    expect((await p.exchange(url.searchParams.get('code')!)).email).toBe('a@b.co');
  });
});
