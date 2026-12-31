import { describe, it, expect } from 'vitest';
import { computeQuote, routeProviders, SandboxProvider, PaystackProvider, signSandboxPayload, WebhookSignatureError, canTransition, refundStatus } from './index';
import { createHmac } from 'node:crypto';

describe('checkout orchestration', () => {
  it('applies discount, fees, tax then voucher in order', () => {
    const q = computeQuote({ lines: [{ amountMinor: 5000, quantity: 2 }], discountMinor: 1000, feePercent: 3, feeFixedMinor: 30, taxRatePercent: 10, voucherAvailableMinor: 500 });
    expect(q.subtotalMinor).toBe(10000);
    expect(q.feeMinor).toBe(Math.round(9000 * 0.03) + 30);
    expect(q.totalMinor).toBe(q.subtotalMinor - q.discountMinor + q.feeMinor + q.taxMinor - q.voucherMinor);
    expect(q.voucherMinor).toBe(500);
  });
  it('never goes negative', () => {
    const q = computeQuote({ lines: [{ amountMinor: 100, quantity: 1 }], discountMinor: 9999, feePercent: 5, feeFixedMinor: 50, taxRatePercent: 0, voucherAvailableMinor: 9999 });
    expect(q.totalMinor).toBe(0); expect(q.feeMinor).toBe(0);
  });
});

describe('provider routing', () => {
  const sandbox = new SandboxProvider('s', 'http://web');
  const paystack = new PaystackProvider('sk_test_x');
  it('respects enabled flag, capability and priority', () => {
    const settings = [{ id: 'sandbox', enabled: true, priority: 10 }, { id: 'paystack', enabled: true, priority: 50 }];
    const r = routeProviders({ method: 'card', currency: 'NGN', country: 'NG', providers: [sandbox, paystack], settings });
    expect(r.map((p) => p.id)).toEqual(['paystack', 'sandbox']);
    expect(routeProviders({ method: 'crypto', currency: 'NGN', providers: [sandbox, paystack], settings }).map((p) => p.id)).toEqual(['sandbox']);
    expect(routeProviders({ method: 'card', currency: 'USD', providers: [paystack], settings: [{ id: 'paystack', enabled: false, priority: 1 }] })).toHaveLength(0);
  });
});

describe('webhook signatures', () => {
  it('sandbox accepts valid and rejects tampered payloads', () => {
    const p = new SandboxProvider('topsecret', 'http://web');
    const raw = JSON.stringify({ eventId: 'e1', type: 'payment.succeeded', providerRef: 'sbx_1' });
    expect(p.parseWebhook(raw, { 'x-sandbox-signature': signSandboxPayload('topsecret', raw) }).eventId).toBe('e1');
    expect(() => p.parseWebhook(raw + ' ', { 'x-sandbox-signature': signSandboxPayload('topsecret', raw) })).toThrow(WebhookSignatureError);
    expect(() => p.parseWebhook(raw, {})).toThrow(WebhookSignatureError);
  });
  it('paystack verifies HMAC-SHA512 over the raw body', () => {
    const p = new PaystackProvider('sk_test_abc');
    const raw = JSON.stringify({ event: 'charge.success', data: { id: 9, reference: 'ref_1', amount: 5000 } });
    const sig = createHmac('sha512', 'sk_test_abc').update(raw).digest('hex');
    expect(p.parseWebhook(raw, { 'x-paystack-signature': sig })).toMatchObject({ type: 'payment.succeeded', providerRef: 'ref_1' });
    expect(() => p.parseWebhook(raw, { 'x-paystack-signature': 'bad' })).toThrow(WebhookSignatureError);
  });
});

describe('transaction lifecycle', () => {
  it('only permits valid transitions', () => {
    expect(canTransition('pending', 'succeeded')).toBe(true);
    expect(canTransition('failed', 'succeeded')).toBe(false);
    expect(canTransition('succeeded', 'refunded')).toBe(true);
    expect(refundStatus(1000, 400)).toBe('partially_refunded'); expect(refundStatus(1000, 1000)).toBe('refunded');
  });
});
