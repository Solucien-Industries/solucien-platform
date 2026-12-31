import { describe, it, expect } from 'vitest';
import { slugify, formatMoney, newId, initials, maskSecret } from './index';

describe('utils', () => {
  it('slugifies', () => { expect(slugify('Café & Bar — 2026!')).toBe('cafe-bar-2026'); expect(slugify('***')).toBe('item'); });
  it('formats minor-unit money', () => { expect(formatMoney(12345, 'USD')).toBe('$123.45'); expect(formatMoney(500, 'JPY')).toContain('500'); });
  it('creates prefixed unique ids', () => { const a = newId('usr'); expect(a).toMatch(/^usr_[0-9a-z]{18}$/); expect(newId('usr')).not.toBe(a); });
  it('initials', () => { expect(initials('Ada Lovelace')).toBe('AL'); expect(initials('')).toBe('?'); });
  it('masks secrets', () => { expect(maskSecret('sk_live_abcdef1234')).toBe('••••••••1234'); });
});
