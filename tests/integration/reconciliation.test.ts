import { describe, it, expect, afterEach } from 'vitest';
import { createTestApp, type TestApp } from '../helpers';
import { reconcilePendingPayments } from '../../apps/api/src/modules/commerce';
import type { PaymentProvider } from '@solucien/payments';

let built: TestApp | null = null;
afterEach(async () => { if (built) { await built.close(); built = null; } });

describe('background payment reconciliation', () => {
  it('idempotently settles stale pending non-sandbox transactions when verify returns succeeded', async () => {
    built = await createTestApp();
    const { ctx } = built;

    let verifyCalls = 0;
    const mockProvider: PaymentProvider = {
      id: 'mock_live',
      name: 'Mock Live',
      capabilities: { methods: ['card'], currencies: ['USD'], countries: ['US'], refunds: false },
      isConfigured: () => true,
      initiate: async () => ({ providerRef: 'ml_1', status: 'pending' }),
      verify: async () => { verifyCalls += 1; return { status: 'succeeded' }; },
      parseWebhook: () => ({ eventId: 'e1', type: 'ignored', providerRef: 'ml_1' }),
    };
    ctx.providers.push(mockProvider);

    const user = ctx.t.users.find({ email: 'customer@solucien.test' })!;
    const oldTs = new Date(Date.now() - 10 * 60_000).toISOString();
    ctx.t.orders.insert({
      id: 'ord_rec_1', userId: user.id, currency: 'USD', subtotalMinor: 2500, discountMinor: 0, feeMinor: 0, taxMinor: 0, voucherMinor: 0,
      totalMinor: 2500, status: 'pending', promoCode: null, voucherCode: null, lines: [{ type: 'credit', label: 'Account credit', amountMinor: 2500, quantity: 1 }],
      idempotencyKey: 'rec-idem-key-1234', createdAt: oldTs, updatedAt: oldTs,
    });
    ctx.t.transactions.insert({
      id: 'txn_rec_1', orderId: 'ord_rec_1', userId: user.id, provider: 'mock_live', method: 'card',
      amountMinor: 2500, currency: 'USD', status: 'pending', providerRef: 'ml_1', redirectUrl: null, refundedMinor: 0,
      createdAt: oldTs, updatedAt: oldTs,
    });

    const first = await reconcilePendingPayments(ctx, 2 * 60_000);
    expect(first).toEqual({ checked: 1, settled: 1 });
    expect(ctx.t.orders.get('ord_rec_1')?.status).toBe('paid');
    expect(ctx.t.transactions.get('txn_rec_1')?.status).toBe('succeeded');
    const bal = ctx.db.prepare("SELECT balance_minor AS b FROM vouchers WHERE owner_id = ? AND kind = 'credit' AND currency = 'USD'").get(user.id) as { b: number };
    expect(bal.b).toBe(2500);

    // Repeating reconciliation must be a no-op and never double-credit.
    const second = await reconcilePendingPayments(ctx, 2 * 60_000);
    expect(second).toEqual({ checked: 0, settled: 0 });
    expect(verifyCalls).toBe(1);
    const balAfter = ctx.db.prepare("SELECT balance_minor AS b FROM vouchers WHERE owner_id = ? AND kind = 'credit' AND currency = 'USD'").get(user.id) as { b: number };
    expect(balAfter.b).toBe(2500);
  });
});
