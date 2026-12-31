/**
 * Promotional instruments. Coupons / promo codes CHANGE THE PRICE.
 * Vouchers and store credit CARRY VALUE and are tracked by balance + ledger — they are not discounts.
 */
export interface Promotion {
  id: string; code: string; type: 'percent' | 'fixed'; value: number; currency: string | null; minSpendMinor: number;
  maxDiscountMinor: number | null; startsAt: string | null; expiresAt: string | null; maxRedemptions: number | null;
  perUserLimit: number | null; stackable: boolean; active: boolean; newCustomersOnly: boolean;
}
export interface PromotionContext {
  subtotalMinor: number; currency: string; now?: Date; totalRedemptions: number; userRedemptions: number; isNewCustomer: boolean;
}
export type PromotionResult = { ok: true; discountMinor: number } | { ok: false; error: string };

export function evaluatePromotion(p: Promotion, c: PromotionContext): PromotionResult {
  const now = c.now ?? new Date();
  if (!p.active) return { ok: false, error: 'This code is not active.' };
  if (p.startsAt && new Date(p.startsAt) > now) return { ok: false, error: 'This code is not valid yet.' };
  if (p.expiresAt && new Date(p.expiresAt) <= now) return { ok: false, error: 'This code has expired.' };
  if (p.type === 'fixed' && p.currency && p.currency !== c.currency) return { ok: false, error: `This code only applies to ${p.currency} orders.` };
  if (c.subtotalMinor < p.minSpendMinor) return { ok: false, error: 'The order is below the minimum spend for this code.' };
  if (p.maxRedemptions != null && c.totalRedemptions >= p.maxRedemptions) return { ok: false, error: 'This code has reached its redemption limit.' };
  if (p.perUserLimit != null && c.userRedemptions >= p.perUserLimit) return { ok: false, error: 'You have already used this code.' };
  if (p.newCustomersOnly && !c.isNewCustomer) return { ok: false, error: 'This code is for first orders only.' };
  let d = p.type === 'percent' ? Math.round((c.subtotalMinor * p.value) / 100) : p.value;
  if (p.maxDiscountMinor != null) d = Math.min(d, p.maxDiscountMinor);
  d = Math.max(0, Math.min(d, c.subtotalMinor));
  return { ok: true, discountMinor: d };
}

/** Stacking rule: more than one coupon is allowed only when every coupon is marked stackable. */
export function canStack(promos: Array<Pick<Promotion, 'stackable'>>): boolean {
  return promos.length <= 1 || promos.every((p) => p.stackable);
}

export interface Voucher { id: string; currency: string; balanceMinor: number; expiresAt: string | null; status: string }
export function voucherUsable(v: Voucher, currency: string, now = new Date()): { ok: true } | { ok: false; error: string } {
  if (v.status === 'disabled') return { ok: false, error: 'This voucher is disabled.' };
  if (v.currency !== currency) return { ok: false, error: `This voucher is valid for ${v.currency} orders only.` };
  if (v.expiresAt && new Date(v.expiresAt) <= now) return { ok: false, error: 'This voucher has expired.' };
  if (v.balanceMinor <= 0) return { ok: false, error: 'This voucher has no remaining balance.' };
  return { ok: true };
}
