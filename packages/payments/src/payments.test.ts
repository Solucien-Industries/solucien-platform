import { describe, it, expect } from 'vitest';
import { computeQuote, routeProviders, SandboxProvider, PaystackProvider, PayFastProvider, OzowProvider, YocoProvider, StripeProvider, ozowHashCheck, signPayFastParams, signSandboxPayload, WebhookSignatureError, canTransition, refundStatus } from './index';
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
    const raw = JSON.stringify({ event: 'charge.success', data: { id: 9, reference: 'ref_1', amount: 5000, currency: 'ZAR' } });
    const sig = createHmac('sha512', 'sk_test_abc').update(raw).digest('hex');
    expect(p.parseWebhook(raw, { 'x-paystack-signature': sig })).toMatchObject({ type: 'payment.succeeded', providerRef: 'ref_1', currency: 'ZAR' });
    expect(() => p.parseWebhook(raw, { 'x-paystack-signature': 'bad' })).toThrow(WebhookSignatureError);
  });
  it('stripe verifies HMAC-SHA256 signature and rejects stale timestamps', () => {
    const p = new StripeProvider({ secretKey: 'sk_test_1', webhookSecret: 'whsec_test_123' });
    const raw = JSON.stringify({ id: 'evt_s1', type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', amount_total: 14900, currency: 'usd' } } });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac('sha256', 'whsec_test_123').update(`${ts}.${raw}`).digest('hex');
    expect(p.parseWebhook(raw, { 'stripe-signature': `t=${ts},v1=${sig}` })).toMatchObject({ type: 'payment.succeeded', providerRef: 'cs_1', amountMinor: 14900, currency: 'USD' });
    const oldTs = '1700000000';
    const oldSig = createHmac('sha256', 'whsec_test_123').update(`${oldTs}.${raw}`).digest('hex');
    expect(() => p.parseWebhook(raw, { 'stripe-signature': `t=${oldTs},v1=${oldSig}` })).toThrow(WebhookSignatureError);
    const disputeRaw = JSON.stringify({ id: 'evt_d1', type: 'charge.dispute.created', data: { object: { id: 'dp_1', payment_intent: 'pi_1', amount: 14900, currency: 'usd' } } });
    const dSig = createHmac('sha256', 'whsec_test_123').update(`${ts}.${disputeRaw}`).digest('hex');
    expect(p.parseWebhook(disputeRaw, { 'stripe-signature': `t=${ts},v1=${dSig}` }).type).toBe('payment.disputed');
  });
  it('payfast requires passphrase in live mode and verifies merchant_id', () => {
    expect(new PayFastProvider({ merchantId: '100', merchantKey: 'k', sandbox: false }).isConfigured()).toBe(false);
    const pf = new PayFastProvider({ merchantId: '100', merchantKey: 'k', passphrase: 'pp', sandbox: false });
    expect(pf.isConfigured()).toBe(true);
    const params: Record<string, string> = { merchant_id: '999', m_payment_id: 'ord_1', payment_status: 'COMPLETE', amount_gross: '10.00' };
    params.signature = signPayFastParams(params, 'pp');
    expect(() => pf.parseWebhook(new URLSearchParams(params).toString(), {})).toThrow(WebhookSignatureError);
  });
  it('ozow rejects mismatched SiteCode and test webhooks in live mode', () => {
    const oz = new OzowProvider({ siteCode: 'LIVE-001', privateKey: 'pk', isTest: false });
    const bad = { SiteCode: 'LIVE-001', TransactionId: 't1', TransactionReference: 'r1', Amount: '100.00', Status: 'Complete', CurrencyCode: 'ZAR', IsTest: 'true', StatusMessage: '', Hash: '' };
    bad.Hash = ozowHashCheck([bad.SiteCode, bad.TransactionId, bad.TransactionReference, bad.Amount, bad.Status, '', '', '', '', '', bad.CurrencyCode, bad.IsTest, bad.StatusMessage], 'pk');
    expect(() => oz.parseWebhook(JSON.stringify(bad), {})).toThrow(WebhookSignatureError);
  });
  it('yoco rejects replayed stale timestamps', () => {
    const key = Buffer.from('yoco-test-signing-key-123456').toString('base64');
    const yc = new YocoProvider({ secretKey: 'sk_test_1', webhookSecret: `whsec_${key}` });
    const raw = JSON.stringify({ id: 'evt_1', type: 'payment.succeeded', payload: { id: 'p1', amount: 1000, currency: 'ZAR' } });
    const ts = '1700000000';
    const sig = createHmac('sha256', Buffer.from(key, 'base64')).update(`m1.${ts}.${raw}`).digest('base64');
    expect(() => yc.parseWebhook(raw, { 'webhook-id': 'm1', 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}` })).toThrow(WebhookSignatureError);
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
