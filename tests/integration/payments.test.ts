import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { signSandboxPayload } from '@solucien/payments';
import { createTestApp, type TestApp } from '../helpers';

let a: TestApp; let cust: string, admin: string, support: string, storeId: string;
beforeAll(async () => {
  a = await createTestApp({ PAYMENTS_SANDBOX_SECRET: 'test-sandbox-secret' });
  cust = a.tokenFor('customer@solucien.test'); admin = a.tokenFor('admin@solucien.test'); support = a.tokenFor('support@solucien.test');
  storeId = (await a.call('GET', '/templates/storefront-commerce')).data.id;
});
afterAll(() => a.close());

const lines = () => [{ type: 'template', templateId: storeId, quantity: 1 }];
const checkout = (body: object, key = `chk-${Math.random().toString(36).slice(2)}-xxxx`, token = cust) => a.call('POST', '/payments/checkout', { token, body: { currency: 'USD', method: 'card', lines: lines(), ...body }, headers: { 'idempotency-key': key } });
const checkoutAs = (token: string, body: object) => checkout(body, undefined, token);
const signed = (ref: string, type: string, amountMinor: number, eventId = `evt-${Math.random()}`) => {
  const raw = JSON.stringify({ eventId, type, providerRef: ref, amountMinor });
  return a.app.inject({ method: 'POST', url: '/api/v1/payments/webhooks/sandbox', headers: { 'content-type': 'application/json', 'x-sandbox-signature': signPayload(raw) }, payload: raw });
};
const signPayload = (raw: string) => signSandboxPayload('test-sandbox-secret', raw);

describe('quotes', () => {
  it('prices from the server, ignoring any client-supplied amount', async () => {
    const q = await a.call('POST', '/payments/quote', { token: cust, body: { currency: 'USD', lines: [{ type: 'template', templateId: storeId, quantity: 1, amountMinor: 1 }] } });
    expect(q.data.subtotalMinor).toBe(14900);
  });
  it('applies coupons and vouchers in the documented order and reports invalid codes without failing the quote', async () => {
    const q = await a.call('POST', '/payments/quote', { token: cust, body: { currency: 'USD', lines: lines(), promoCode: 'WELCOME10', voucherCode: 'GIFT-DEMO-50' } });
    expect(q.data).toMatchObject({ discountMinor: 1490, voucherMinor: 5000, totalMinor: 14900 - 1490 - 5000 });
    const bad = await a.call('POST', '/payments/quote', { token: cust, body: { currency: 'USD', lines: lines(), promoCode: 'NOPE' } });
    expect(bad.data.promoError).toBeTruthy(); expect(bad.data.discountMinor).toBe(0);
    expect((await a.call('POST', '/payments/quote', { token: cust, body: { currency: 'USD', lines: lines(), promoCode: 'SAVE25' } })).data.discountMinor).toBe(2500);
  });
  it('rejects mismatched currency and tiny top-ups', async () => {
    expect((await a.call('POST', '/payments/quote', { token: cust, body: { currency: 'EUR', lines: lines() } })).status).toBe(422);
    expect((await a.call('POST', '/payments/quote', { token: cust, body: { currency: 'USD', lines: [{ type: 'credit', amountMinor: 100 }] } })).status).toBe(400);
  });
});

describe('checkout, webhooks and settlement', () => {
  let ref: string; let orderId: string; let txId: string;
  it('creates a pending order and is idempotent', async () => {
    const key = 'checkout-key-0001';
    const first = await checkout({}, key); const again = await checkout({}, key);
    expect(first.status).toBe(200); expect(first.data.status).toBe('pending'); expect(first.data.redirectUrl).toContain('/pay/sandbox/');
    expect(again.data.orderId).toBe(first.data.orderId);
    expect(a.ctx.db.prepare("SELECT COUNT(*) n FROM orders WHERE idempotency_key = ?").get(key)).toEqual({ n: 1 });
    ref = first.data.transaction.providerRef; orderId = first.data.orderId; txId = first.data.transaction.id;
  });
  it('rejects forged, tampered and unsigned webhooks', async () => {
    const raw = JSON.stringify({ eventId: 'forged', type: 'payment.succeeded', providerRef: ref, amountMinor: 14900 });
    for (const sig of ['', 'deadbeef', signSandboxPayload('wrong-secret', raw)]) {
      const r = await a.app.inject({ method: 'POST', url: '/api/v1/payments/webhooks/sandbox', headers: { 'content-type': 'application/json', 'x-sandbox-signature': sig }, payload: raw });
      expect(r.statusCode).toBe(401);
    }
    expect(a.ctx.t.orders.get(orderId).status).toBe('pending');
  });
  it('ignores a success event whose amount does not match the transaction', async () => {
    const r = await signed(ref, 'payment.succeeded', 1); expect(JSON.parse(r.body).data.reason).toBe('amount_mismatch');
    expect(a.ctx.t.orders.get(orderId).status).toBe('pending');
  });
  it('settles exactly once even if the provider replays the event', async () => {
    const evt = 'evt-replay-1';
    expect(JSON.parse((await signed(ref, 'payment.succeeded', 14900, evt)).body).data).toEqual({ received: true });
    const receipt1 = a.ctx.t.orders.get(orderId).receiptNumber;
    expect(JSON.parse((await signed(ref, 'payment.succeeded', 14900, evt)).body).data).toEqual({ duplicate: true });
    expect(JSON.parse((await signed(ref, 'payment.succeeded', 14900, 'evt-other')).body).data.received).toBe(true); // different event, already paid: no-op
    expect(a.ctx.t.orders.get(orderId)).toMatchObject({ status: 'paid', receiptNumber: receipt1 });
    expect(a.ctx.db.prepare("SELECT COUNT(*) n FROM ledger_entries WHERE kind = 'payment' AND order_id = ?").get(orderId)).toEqual({ n: 1 });
  });
  it('issues a receipt, grants the purchased entitlement and allows provisioning the paid template', async () => {
    const rc = await a.call('GET', `/payments/orders/${orderId}/receipt`, { token: cust });
    expect(rc.data.number).toMatch(/^RCP-\d{4}-\d{6}$/); expect(rc.data.totalMinor).toBe(14900);
    expect((await a.call('GET', `/payments/orders/${orderId}/receipt`, { token: admin })).status).toBe(404); // receipts are private to the buyer
    expect((await a.call('GET', '/templates/storefront-commerce', { token: cust })).data.entitled).toBe(true);
    const p = await a.call('POST', '/projects', { token: cust, body: { templateSlug: 'storefront-commerce', name: 'Paid Shop', config: { businessName: 'Shop', currency: 'USD' } }, headers: { 'idempotency-key': 'paid-project-123' } });
    expect(p.status).toBe(202);
  });
  it('supports permissioned partial and full refunds that can never exceed the payment', async () => {
    expect((await a.call('POST', `/admin/transactions/${txId}/refund`, { token: support, body: { amountMinor: 100, reason: 'Support attempt' } })).status).toBe(403);
    expect((await a.call('POST', `/admin/transactions/${txId}/refund`, { token: admin, body: { amountMinor: 5000, reason: 'Goodwill' } })).data.status).toBe('partially_refunded');
    expect((await a.call('POST', `/admin/transactions/${txId}/refund`, { token: admin, body: { amountMinor: 9901, reason: 'Too much' } })).status).toBe(400);
    expect((await a.call('POST', `/admin/transactions/${txId}/refund`, { token: admin, body: { amountMinor: 9900, reason: 'Remainder' } })).data.status).toBe('refunded');
    expect((await a.call('POST', `/admin/transactions/${txId}/refund`, { token: admin, body: { amountMinor: 1, reason: 'Again' } })).status).toBe(409);
  });
  it('prevents concurrent double refunds against the same transaction', async () => {
    const co = await checkout({}, 'concurrent-refund-key-01');
    const cref = co.data.transaction.providerRef;
    const cTxId = co.data.transaction.id;
    await signed(cref, 'payment.succeeded', 14900, 'evt-concurrent-refund-pay');
    const [r1, r2] = await Promise.all([
      a.call('POST', `/admin/transactions/${cTxId}/refund`, { token: admin, body: { amountMinor: 14900, reason: 'First attempt' } }),
      a.call('POST', `/admin/transactions/${cTxId}/refund`, { token: admin, body: { amountMinor: 14900, reason: 'Second attempt' } }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses[0]).toBe(200);
    expect([400, 409]).toContain(statuses[1]);
    expect(a.ctx.t.transactions.get(cTxId).refundedMinor).toBe(14900);
  });
});

describe('vouchers and promotions under failure and contention', () => {
  it('debits a voucher atomically, prevents double spending, and restores the balance when payment fails', async () => {
    const co = await checkout({ voucherCode: 'GIFT-DEMO-50' });
    expect(co.data.quote.voucherMinor).toBe(5000);
    expect(a.ctx.t.vouchers.find({ code: 'GIFT-DEMO-50' }).balanceMinor).toBe(0);
    const second = await checkout({ voucherCode: 'GIFT-DEMO-50' });
    expect(second.status).toBe(422); expect(second.error.code).toBe('VOUCHER_INVALID');
    const ref = co.data.transaction.providerRef;
    await a.call('POST', `/payments/sandbox/${ref}/complete`, { token: cust, body: { outcome: 'failure' } });
    expect(a.ctx.t.vouchers.find({ code: 'GIFT-DEMO-50' }).balanceMinor).toBe(5000);
    expect(a.ctx.t.orders.get(co.data.orderId).status).toBe('failed');
    const ledger = a.ctx.db.prepare("SELECT kind, delta_minor FROM voucher_ledger WHERE voucher_id = ? ORDER BY rowid").all(a.ctx.t.vouchers.find({ code: 'GIFT-DEMO-50' }).id);
    expect(ledger.map((l: any) => l.kind)).toEqual(['issue', 'redeem', 'release']);
  });
  it('enforces coupon per-user limits and releases a reserved redemption when payment fails', async () => {
    const now = new Date().toISOString();
    a.ctx.t.users.insert({ id: 'usr_newbie', email: 'newbie@example.com', name: 'New Customer', role: 'user', status: 'active', failedLogins: 0, createdAt: now, updatedAt: now });
    const newbie = a.tokenFor('newbie@example.com');
    const checkout = (b: object) => checkoutAs(newbie, b);
    // WELCOME10 is first-order-only: the seeded customer has already paid, so it is refused for them
    expect((await checkoutAs(cust, { promoCode: 'WELCOME10' })).error.code).toBe('PROMO_INVALID');
    const first = await checkout({ promoCode: 'WELCOME10' });
    expect(first.data.quote.discountMinor).toBe(1490);
    expect(a.ctx.db.prepare("SELECT status FROM promotion_redemptions WHERE order_id = ?").get(first.data.orderId)).toEqual({ status: 'reserved' });
    expect((await checkout({ promoCode: 'WELCOME10' })).error.code).toBe('PROMO_INVALID'); // per-user limit counts the reservation
    await a.call('POST', `/payments/sandbox/${first.data.transaction.providerRef}/complete`, { token: newbie, body: { outcome: 'failure' } });
    expect(a.ctx.db.prepare("SELECT status FROM promotion_redemptions WHERE order_id = ?").get(first.data.orderId)).toEqual({ status: 'released' });
    expect((await checkout({ promoCode: 'WELCOME10' })).status).toBe(200); // available again
  });
  it('a fully covered order is paid immediately without involving a provider', async () => {
    await a.call('POST', '/admin/vouchers', { token: admin, body: { code: 'FULLPAY-1', kind: 'gift', currency: 'USD', amountMinor: 20000 } });
    const r = await checkout({ voucherCode: 'FULLPAY-1' });
    expect(r.data).toMatchObject({ status: 'paid', transaction: null }); expect(a.ctx.t.vouchers.find({ code: 'FULLPAY-1' }).balanceMinor).toBe(5100);
  });
  it('top-ups create store credit that can be spent later', async () => {
    const top = await checkout({ lines: [{ type: 'credit', amountMinor: 2500, quantity: 1 }] });
    await a.call('POST', `/payments/sandbox/${top.data.transaction.providerRef}/complete`, { token: cust, body: { outcome: 'success' } });
    expect((await a.call('GET', '/payments/balance', { token: cust })).data).toEqual([{ currency: 'USD', balanceMinor: 2500 }]);
    const spend = await a.call('POST', '/payments/quote', { token: cust, body: { currency: 'USD', lines: lines(), useCredit: true } });
    expect(spend.data.voucherMinor).toBe(2500);
  });
  it('store credit belongs to its owner only', async () => {
    const code = a.ctx.db.prepare("SELECT code FROM vouchers WHERE kind = 'credit'").get() as { code: string };
    a.ctx.t.users.insert({ id: 'usr_thief', email: 'thief@example.com', name: 'Thief', role: 'user', status: 'active', failedLogins: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    const q = await a.call('POST', '/payments/quote', { token: a.tokenFor('thief@example.com'), body: { currency: 'USD', lines: lines(), voucherCode: code.code } });
    expect(q.data.voucherMinor).toBe(0); expect(q.data.voucherError).toBeTruthy();
  });
});

describe('module gating and configuration', () => {
  it('disabling Payments removes its routes and hides it from public config; re-enabling restores it', async () => {
    expect((await a.call('GET', '/payments/methods?currency=USD', { token: cust })).data.length).toBeGreaterThan(0);
    expect((await a.call('PATCH', '/admin/config', { token: admin, body: { modules: { payments: false } } })).status).toBe(200);
    const off = await a.call('GET', '/payments/methods?currency=USD', { token: cust });
    expect(off.status).toBe(404); expect(off.error.code).toBe('MODULE_DISABLED');
    expect((await a.call('GET', '/config/public')).data.modules.payments).toBe(false);
    await a.call('PATCH', '/admin/config', { token: admin, body: { modules: { payments: true } } });
    expect((await a.call('GET', '/payments/methods?currency=USD', { token: cust })).status).toBe(200);
  });
  it('provider routing honours admin configuration', async () => {
    await a.call('PATCH', '/admin/config', { token: admin, body: { payments: { providers: [{ id: 'sandbox', enabled: false, priority: 1 }] } } });
    const r = await checkout({});
    expect(r.status).toBe(422); expect(r.error.code).toBe('NO_PROVIDER');
    await a.call('PATCH', '/admin/config', { token: admin, body: { payments: { providers: [{ id: 'sandbox', enabled: true, priority: 100 }] } } });
  });
  it('config changes are audited with before and after values', async () => {
    await a.call('PATCH', '/admin/config', { token: admin, body: { brand: { name: 'Acme Platform' } } });
    const ev = (await a.call('GET', '/admin/audit?action=config.updated', { token: admin })).data[0];
    expect(ev.before.brand.name).toBe('Solucien'); expect(ev.after.brand.name).toBe('Acme Platform');
  });
});
