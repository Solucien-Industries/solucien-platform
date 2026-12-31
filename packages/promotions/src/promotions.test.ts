import { describe, it, expect } from 'vitest';
import { evaluatePromotion, canStack, voucherUsable, type Promotion } from './index';

const base: Promotion = { id: 'p', code: 'SAVE10', type: 'percent', value: 10, currency: null, minSpendMinor: 0, maxDiscountMinor: null, startsAt: null, expiresAt: null, maxRedemptions: null, perUserLimit: null, stackable: false, active: true, newCustomersOnly: false };
const ctx = { subtotalMinor: 10000, currency: 'USD', totalRedemptions: 0, userRedemptions: 0, isNewCustomer: true };

describe('promotions', () => {
  it('applies percentage with cap', () => {
    expect(evaluatePromotion(base, ctx)).toEqual({ ok: true, discountMinor: 1000 });
    expect(evaluatePromotion({ ...base, maxDiscountMinor: 400 }, ctx)).toEqual({ ok: true, discountMinor: 400 });
  });
  it('never discounts more than the subtotal', () => { expect(evaluatePromotion({ ...base, type: 'fixed', value: 99999, currency: 'USD' }, ctx)).toEqual({ ok: true, discountMinor: 10000 }); });
  it('enforces min spend, expiry, limits, eligibility', () => {
    expect(evaluatePromotion({ ...base, minSpendMinor: 20000 }, ctx).ok).toBe(false);
    expect(evaluatePromotion({ ...base, expiresAt: '2000-01-01T00:00:00Z' }, ctx).ok).toBe(false);
    expect(evaluatePromotion({ ...base, maxRedemptions: 5 }, { ...ctx, totalRedemptions: 5 }).ok).toBe(false);
    expect(evaluatePromotion({ ...base, perUserLimit: 1 }, { ...ctx, userRedemptions: 1 }).ok).toBe(false);
    expect(evaluatePromotion({ ...base, newCustomersOnly: true }, { ...ctx, isNewCustomer: false }).ok).toBe(false);
    expect(evaluatePromotion({ ...base, active: false }, ctx).ok).toBe(false);
  });
  it('stacking requires every coupon to be stackable', () => {
    expect(canStack([{ stackable: false }])).toBe(true);
    expect(canStack([{ stackable: true }, { stackable: false }])).toBe(false);
  });
  it('vouchers check currency, expiry and balance', () => {
    const v = { id: 'v', currency: 'USD', balanceMinor: 500, expiresAt: null, status: 'active' };
    expect(voucherUsable(v, 'USD').ok).toBe(true);
    expect(voucherUsable(v, 'EUR').ok).toBe(false);
    expect(voucherUsable({ ...v, balanceMinor: 0 }, 'USD').ok).toBe(false);
  });
});
