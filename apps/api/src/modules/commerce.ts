import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { computeQuote, routeProviders, canTransition, refundStatus, isMethod, METHODS, signSandboxPayload, SANDBOX_SIGNATURE_HEADER, WebhookSignatureError, ADAPTER_READY_PROVIDERS, type MethodId } from '@solucien/payments';
import { evaluatePromotion, voucherUsable } from '@solucien/promotions';
import { fromRows, now } from '@solucien/database';
import { newId } from '@solucien/utils';
import type { CheckoutResult, ProviderInfo, Quote, QuoteLine, Receipt, TransactionDto } from '@solucien/types';
import { Routes, HttpError, badRequest, conflict, forbidden, notFound, paged, created, pageQuery, offset } from '../http';
import type { AppContext, AuthUser } from '../context';
import { grantReferralRewardIfPending } from './growth';

const lineSchema = z.object({ type: z.enum(['credit', 'template']), templateId: z.string().optional(), amountMinor: z.number().int().min(1).max(10_000_000).optional(), quantity: z.number().int().min(1).max(10).default(1) });
const quoteBody = z.object({ lines: z.array(lineSchema).min(1).max(10), currency: z.string().length(3), promoCode: z.string().trim().max(40).optional(), voucherCode: z.string().trim().max(40).optional(), useCredit: z.boolean().optional() });

function releaseOrder(c: AppContext, order: any) {
  c.db.prepare("UPDATE promotion_redemptions SET status = 'released' WHERE order_id = ? AND status = 'reserved'").run(order.id);
  if (order.voucherMinor > 0 && order.voucherCode) {
    const v = c.t.vouchers.find({ code: order.voucherCode });
    if (v) {
      // Never reactivate an admin-disabled voucher on order release.
      c.db.prepare("UPDATE vouchers SET balance_minor = balance_minor + ?, status = CASE WHEN status = 'depleted' THEN 'active' ELSE status END WHERE id = ?").run(order.voucherMinor, v.id);
      c.t.voucherLedger.insert({ id: newId('vle'), voucherId: v.id, deltaMinor: order.voucherMinor, kind: 'release', orderId: order.id, note: 'Payment did not complete', createdAt: now() });
    }
  }
}

function nextReceiptNumber(c: AppContext) {
  const year = new Date().getFullYear();
  const prefix = `RCP-${year}-`;
  const row = c.db.prepare('SELECT MAX(CAST(substr(receipt_number, 10) AS INTEGER)) AS max_seq FROM orders WHERE receipt_number LIKE ?').get(`${prefix}%`) as { max_seq: number | null };
  return `${prefix}${String((row.max_seq ?? 0) + 1).padStart(6, '0')}`;
}

export function settleOrderSync(c: AppContext, orderId: string, outcome: 'success' | 'failure', reason?: string): { userId: string; type: 'payment_succeeded' | 'payment_failed'; title: string; body: string } | null {
  const order = c.t.orders.get(orderId); if (!order || order.status !== 'pending') return null; // idempotent
  const tx = c.db.prepare('SELECT * FROM transactions WHERE order_id = ? ORDER BY created_at DESC LIMIT 1').get(orderId) as any;
  if (outcome === 'success') {
    const receiptNumber = nextReceiptNumber(c);
    c.t.orders.update(orderId, { status: 'paid', receiptNumber, updatedAt: now() });
    if (tx && canTransition(tx.status, 'succeeded')) { c.t.transactions.update(tx.id, { status: 'succeeded', updatedAt: now() }); c.t.ledger.insert({ id: newId('led'), kind: 'payment', transactionId: tx.id, orderId, amountMinor: tx.amount_minor, currency: tx.currency, createdAt: now() }); }
    c.db.prepare("UPDATE promotion_redemptions SET status = 'confirmed' WHERE order_id = ? AND status = 'reserved'").run(orderId);
    for (const l of order.lines as QuoteLine[]) {
      if (l.type === 'template' && l.templateId) c.db.prepare('INSERT OR IGNORE INTO entitlements (id, user_id, template_id, order_id, created_at) VALUES (?,?,?,?,?)').run(newId('ent'), order.userId, l.templateId, orderId, now());
      if (l.type === 'credit') {
        let v = c.db.prepare("SELECT id FROM vouchers WHERE owner_id = ? AND kind = 'credit' AND currency = ? AND status != 'disabled' LIMIT 1").get(order.userId, order.currency) as { id: string } | undefined;
        if (!v) { v = { id: newId('vch') }; c.t.vouchers.insert({ id: v.id, code: `CR-${randomBytes(5).toString('hex').toUpperCase()}`, kind: 'credit', currency: order.currency, initialMinor: 0, balanceMinor: 0, ownerId: order.userId, status: 'active', createdAt: now() }); }
        c.db.prepare("UPDATE vouchers SET balance_minor = balance_minor + ?, initial_minor = initial_minor + ?, status = 'active' WHERE id = ?").run(l.amountMinor, l.amountMinor, v.id);
        c.t.voucherLedger.insert({ id: newId('vle'), voucherId: v.id, deltaMinor: l.amountMinor, kind: 'topup', orderId, note: 'Top-up', createdAt: now() });
      }
    }
    grantReferralRewardIfPending(c, order.userId, orderId, order.currency);
    return { userId: order.userId, type: 'payment_succeeded', title: 'Payment received', body: `Receipt ${receiptNumber}` };
  }
  c.t.orders.update(orderId, { status: 'failed', updatedAt: now() });
  if (tx && canTransition(tx.status, 'failed')) c.t.transactions.update(tx.id, { status: 'failed', failureReason: reason ?? 'Payment was declined', updatedAt: now() });
  releaseOrder(c, order);
  return { userId: order.userId, type: 'payment_failed', title: 'Payment did not complete', body: reason ?? 'Your payment was declined. You have not been charged.' };
}

export async function reconcilePendingPayments(c: AppContext, olderThanMs = 2 * 60_000): Promise<{ checked: number; settled: number }> {
  const cutoff = new Date(Date.now() - olderThanMs).toISOString();
  const stale = c.db.prepare("SELECT id, order_id, provider, provider_ref FROM transactions WHERE status = 'pending' AND provider != 'sandbox' AND created_at < ? LIMIT 20").all(cutoff) as Array<{ id: string; order_id: string; provider: string; provider_ref: string }>;
  let checked = 0;
  let settled = 0;
  for (const tx of stale) {
    const prov = c.providers.find((p) => p.id === tx.provider);
    if (!prov || !prov.isConfigured()) continue;
    checked += 1;
    try {
      const v = await prov.verify(tx.provider_ref);
      if (v.status !== 'succeeded' && v.status !== 'failed') continue;
      const outcome = v.status === 'succeeded' ? 'success' : 'failure';
      const notice = c.db.transaction(() => settleOrderSync(c, tx.order_id, outcome, v.status === 'failed' ? 'Payment verification failed' : undefined))();
      if (notice) {
        settled += 1;
        c.audit.record(null, null, { action: `payment.reconciled_${v.status}`, entityType: 'transaction', entityId: tx.id, meta: { provider: tx.provider, source: 'reconciler' } });
        await c.notify.notify(notice.userId, { type: notice.type, title: notice.title, body: notice.body, link: '/billing' });
      }
    } catch { /* ignore transient provider errors during background sweep */ }
  }
  return { checked, settled };
}

export function commerceRoutes(c: AppContext): Routes {
  const r = new Routes(); const pay = 'payments' as const; const promo = 'promotions' as const;

  // ---------- pricing ----------
  function resolveLines(input: z.infer<typeof quoteBody>['lines'], currency: string): QuoteLine[] {
    return input.map((l) => {
      if (l.type === 'credit') {
        if (!l.amountMinor || l.amountMinor < 500) throw badRequest('Minimum top-up is 5.00.');
        return { type: 'credit', label: 'Account credit', amountMinor: l.amountMinor, quantity: 1 };
      }
      const t = l.templateId ? c.t.templates.get(l.templateId) : null;
      if (!t || t.status !== 'published' || t.access !== 'paid') throw new HttpError(422, 'ITEM_UNAVAILABLE', 'That template is not available for purchase.');
      if (t.currency !== currency) throw new HttpError(422, 'CURRENCY_MISMATCH', `This template is priced in ${t.currency}.`);
      return { type: 'template', label: t.name, amountMinor: t.priceCents, quantity: 1, templateId: t.id }; // price always comes from the server
    });
  }

  function buildQuote(user: AuthUser, input: z.infer<typeof quoteBody>, strict: boolean) {
    const regional = c.settings.regional();
    if (!regional.currencies.includes(input.currency)) throw badRequest('That currency is not supported.');
    const lines = resolveLines(input.lines, input.currency);
    const subtotal = lines.reduce((s, l) => s + l.amountMinor * l.quantity, 0);
    const ps = c.settings.payments();
    let discount = 0; let promoError: string | null = null; let promoRow: any = null;
    if (input.promoCode && c.settings.moduleEnabled('promotions')) {
      promoRow = c.t.promotions.find({ code: input.promoCode });
      if (!promoRow) promoError = 'That code is not recognised.';
      else {
        const used = c.db.prepare("SELECT COUNT(*) n, SUM(user_id = ?) mine FROM promotion_redemptions WHERE promotion_id = ? AND status IN ('reserved','confirmed')").get(user.id, promoRow.id) as { n: number; mine: number | null };
        const paidBefore = (c.db.prepare("SELECT COUNT(*) n FROM orders WHERE user_id = ? AND status IN ('paid','pending')").get(user.id) as { n: number }).n;
        const res = evaluatePromotion({ ...promoRow, stackable: !!promoRow.stackable, active: !!promoRow.active, newCustomersOnly: !!promoRow.newCustomersOnly }, { subtotalMinor: subtotal, currency: input.currency, totalRedemptions: used.n, userRedemptions: used.mine ?? 0, isNewCustomer: paidBefore === 0 });
        if (res.ok) discount = res.discountMinor; else { promoError = res.error; promoRow = null; }
      }
      if (strict && promoError) throw new HttpError(422, 'PROMO_INVALID', promoError);
    }
    let voucherAvail = 0; let voucherError: string | null = null; let voucherRow: any = null;
    if (c.settings.moduleEnabled('promotions') && (input.voucherCode || input.useCredit)) {
      voucherRow = input.voucherCode ? c.t.vouchers.find({ code: input.voucherCode })
        : c.t.vouchers.db.prepare("SELECT * FROM vouchers WHERE owner_id = ? AND kind = 'credit' AND currency = ? AND status = 'active' ORDER BY balance_minor DESC LIMIT 1").get(user.id, input.currency) as any;
      if (voucherRow && !input.voucherCode) voucherRow = fromRows([voucherRow])[0];
      if (!voucherRow) voucherError = input.voucherCode ? 'That voucher code is not recognised.' : null;
      else if (voucherRow.kind === 'credit' && voucherRow.ownerId !== user.id) { voucherError = 'That voucher code is not recognised.'; voucherRow = null; }
      else { const u = voucherUsable(voucherRow, input.currency); if (u.ok) voucherAvail = voucherRow.balanceMinor; else { voucherError = u.error; voucherRow = null; } }
      if (strict && voucherError) throw new HttpError(422, 'VOUCHER_INVALID', voucherError);
    }
    const q = computeQuote({ lines, discountMinor: discount, feePercent: ps.feePercent, feeFixedMinor: ps.feeFixedMinor, taxRatePercent: ps.taxRatePercent, voucherAvailableMinor: voucherAvail });
    const quote: Quote = { currency: input.currency, ...q, promoCode: promoRow ? promoRow.code : null, promoError, voucherCode: voucherRow ? voucherRow.code : null, voucherError, lines };
    return { quote, promoRow, voucherRow, lines };
  }

  // ---------- settlement ----------
  const isUniqueError = (e: unknown) => {
    const err = e as { code?: string; message?: string } | null;
    return err?.code === 'SQLITE_CONSTRAINT_UNIQUE' || err?.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' || /UNIQUE constraint failed/i.test(err?.message ?? '');
  };
  const settleSync = (orderId: string, outcome: 'success' | 'failure', reason?: string) => settleOrderSync(c, orderId, outcome, reason);
  async function settle(orderId: string, outcome: 'success' | 'failure', reason?: string) {
    const notice = c.db.transaction(() => settleSync(orderId, outcome, reason))();
    if (notice) await c.notify.notify(notice.userId, { type: notice.type, title: notice.title, body: notice.body, link: '/billing' });
  }

  async function processWebhook(providerId: string, raw: string, headers: Record<string, any>) {
    const provider = c.providers.find((p) => p.id === providerId); if (!provider) throw notFound('Provider');
    let ev;
    try { ev = provider.parseWebhook(raw, headers); }
    catch (e) {
      if (e instanceof WebhookSignatureError) {
        c.audit.record(null, null, { action: 'payment.webhook_invalid_signature', entityType: 'webhook', entityId: providerId, meta: { bytes: raw.length } });
        throw new HttpError(401, 'INVALID_SIGNATURE', 'Webhook signature verification failed.');
      }
      throw badRequest('Unrecognised webhook payload.');
    }
    if (ev.type === 'ignored') return { ignored: true };
    if (providerId === 'payfast' && !c.env.PAYFAST_SANDBOX && provider.validateItn) {
      const valid = await provider.validateItn(raw);
      if (!valid) {
        c.audit.record(null, null, { action: 'payment.webhook_itn_rejected', entityType: 'webhook', entityId: providerId, meta: { providerRef: ev.providerRef } });
        throw new HttpError(401, 'INVALID_SIGNATURE', 'PayFast ITN confirmation failed.');
      }
    }
    if (ev.type === 'refund.processed') {
      const outcome = c.db.transaction(() => {
        try { c.t.webhookEvents.insert({ id: newId('whk'), provider: providerId, eventId: ev.eventId, receivedAt: now() }); }
        catch (e) { if (isUniqueError(e)) return 'duplicate' as const; throw e; }
        const rfd = c.t.refunds.find({ providerRef: ev.providerRef });
        if (!rfd) return 'ignored' as const;
        if (rfd.status !== 'processed') {
          c.t.refunds.update(rfd.id, { status: 'processed' });
          const tx = c.t.transactions.get(rfd.transactionId);
          if (tx) {
            c.t.transactions.update(tx.id, { status: refundStatus(tx.amountMinor, tx.refundedMinor), updatedAt: now() });
            c.t.ledger.insert({ id: newId('led'), kind: 'refund', transactionId: tx.id, orderId: tx.orderId, amountMinor: -rfd.amountMinor, currency: tx.currency, createdAt: now() });
          }
        }
        return 'received' as const;
      })();
      return outcome === 'duplicate' ? { duplicate: true } : outcome === 'ignored' ? { ignored: true } : { received: true };
    }
    const tx = c.t.transactions.find({ providerRef: ev.providerRef }); if (!tx) return { ignored: true };
    if (ev.currency && ev.currency.toUpperCase() !== String(tx.currency).toUpperCase()) {
      c.audit.record(null, null, { action: 'payment.currency_mismatch', entityType: 'transaction', entityId: tx.id, meta: { expected: tx.currency, received: ev.currency } });
      return { ignored: true, reason: 'currency_mismatch' };
    }
    if (ev.type === 'payment.disputed') {
      try { c.t.webhookEvents.insert({ id: newId('whk'), provider: providerId, eventId: ev.eventId, receivedAt: now() }); }
      catch (e) { if (isUniqueError(e)) return { duplicate: true }; throw e; }
      c.audit.record(null, null, { action: 'payment.disputed', entityType: 'transaction', entityId: tx.id, meta: { provider: providerId, providerRef: ev.providerRef, amountMinor: ev.amountMinor ?? tx.amountMinor } });
      await c.notify.notify(tx.userId, { type: 'payment_disputed', title: 'Payment dispute opened', body: 'Your payment is under review. Please contact support if needed.', link: '/billing' });
      return { received: true, disputed: true };
    }
    if (ev.type === 'payment.succeeded' && ev.amountMinor !== undefined && ev.amountMinor !== tx.amountMinor) {
      c.audit.record(null, null, { action: 'payment.amount_mismatch', entityType: 'transaction', entityId: tx.id, meta: { expected: tx.amountMinor, received: ev.amountMinor } });
      return { ignored: true, reason: 'amount_mismatch' };
    }
    let notice: ReturnType<typeof settleSync> = null;
    try {
      notice = c.db.transaction(() => {
        c.t.webhookEvents.insert({ id: newId('whk'), provider: providerId, eventId: ev.eventId, receivedAt: now() });
        if (ev.type === 'payment.succeeded') return settleSync(tx.orderId, 'success');
        if (ev.type === 'payment.failed') return settleSync(tx.orderId, 'failure');
        return null;
      })();
    } catch (e) {
      if (isUniqueError(e)) return { duplicate: true };
      throw e;
    }
    if (notice) await c.notify.notify(notice.userId, { type: notice.type, title: notice.title, body: notice.body, link: '/billing' });
    return { received: true };
  }

  // ---------- customer endpoints ----------
  r.add({ method: 'GET', path: '/payments/methods', summary: 'Payment methods available for a currency/country', tag: 'Payments', module: pay, query: z.object({ currency: z.string().length(3), country: z.string().length(2).optional() }), handler: ({ query }) => {
    const ps = c.settings.payments();
    return ps.methods.filter(isMethod).filter((m) => m !== 'voucher' && m !== 'account_balance').map((m) => ({ m, providers: routeProviders({ method: m, currency: query.currency, country: query.country, providers: c.providers, settings: ps.providers }) }))
      .filter((x) => x.providers.length).map(({ m, providers }) => ({ id: m, label: METHODS[m].label, description: METHODS[m].description, providers: providers.map((p) => p.id) }));
  } });

  r.add({ method: 'POST', path: '/payments/quote', summary: 'Price an order: discounts, fees, tax and vouchers', tag: 'Payments', module: pay, rateLimit: { max: 30, timeWindow: '1 minute' }, body: quoteBody, handler: ({ body, user }) => buildQuote(user, body, false).quote });

  r.add({ method: 'GET', path: '/payments/balance', summary: 'Store-credit balances', tag: 'Payments', module: pay, handler: ({ user }) =>
    c.db.prepare("SELECT currency, balance_minor AS balanceMinor FROM vouchers WHERE owner_id = ? AND kind = 'credit' AND status = 'active' AND balance_minor > 0").all(user.id) });

  r.add({ method: 'POST', path: '/payments/checkout', summary: 'Create an order and start payment (idempotent)', tag: 'Payments', module: pay, rateLimit: { max: 20, timeWindow: '1 minute' },
    body: quoteBody.extend({ method: z.string(), country: z.string().length(2).optional() }), handler: async ({ body, user, req }): Promise<CheckoutResult> => {
      const key = String(req.headers['idempotency-key'] ?? '').trim();
      if (key.length < 8 || key.length > 100) throw badRequest('An Idempotency-Key header (8–100 characters) is required.');
      const existing = c.t.orders.find({ userId: user.id, idempotencyKey: key });
      const view = (o: any): CheckoutResult => {
        const tx = c.db.prepare('SELECT * FROM transactions WHERE order_id = ? ORDER BY created_at DESC LIMIT 1').get(o.id) as any;
        return { orderId: o.id, transaction: tx ? txDto(fromRows([tx])[0]) : null, status: o.status === 'paid' ? 'paid' : o.status === 'failed' ? 'failed' : 'pending', redirectUrl: tx?.redirect_url ?? null,
          quote: { currency: o.currency, subtotalMinor: o.subtotalMinor, discountMinor: o.discountMinor, feeMinor: o.feeMinor, taxMinor: o.taxMinor, voucherMinor: o.voucherMinor, totalMinor: o.totalMinor, promoCode: o.promoCode, promoError: null, voucherCode: o.voucherCode, voucherError: null, lines: o.lines } };
      };
      if (existing) return view(existing);

      const { quote, promoRow, voucherRow } = buildQuote(user, body, true);
      const topupTotal = quote.lines.filter((l) => l.type === 'credit').reduce((s, l) => s + l.amountMinor * l.quantity, 0);
      if (topupTotal > 0) {
        const curRow = c.db.prepare("SELECT COALESCE(SUM(balance_minor), 0) AS bal FROM vouchers WHERE owner_id = ? AND kind = 'credit' AND currency = ? AND status = 'active'").get(user.id, quote.currency) as { bal: number };
        if ((curRow.bal ?? 0) + topupTotal > c.env.PAYMENTS_MAX_CREDIT_MINOR) {
          throw badRequest('This top-up would exceed the maximum store-credit balance limit.');
        }
      }
      const ps = c.settings.payments(); let providers: ReturnType<typeof routeProviders> = []; const method = body.method as MethodId;
      if (quote.totalMinor > 0) {
        if (!isMethod(method) || !ps.methods.includes(method)) throw new HttpError(422, 'METHOD_UNAVAILABLE', 'That payment method is not available.');
        providers = routeProviders({ method, currency: quote.currency, country: body.country, providers: c.providers, settings: ps.providers });
        if (!providers.length) throw new HttpError(422, 'NO_PROVIDER', 'No payment provider is available for that method and currency.');
      }
      const orderId = newId('ord');
      try {
        c.db.transaction(() => {
          c.t.orders.insert({ id: orderId, userId: user.id, currency: quote.currency, subtotalMinor: quote.subtotalMinor, discountMinor: quote.discountMinor, feeMinor: quote.feeMinor, taxMinor: quote.taxMinor, voucherMinor: quote.voucherMinor,
            totalMinor: quote.totalMinor, status: 'pending', promoCode: quote.promoCode, voucherCode: quote.voucherCode, lines: quote.lines, idempotencyKey: key, createdAt: now(), updatedAt: now() });
          if (promoRow && quote.discountMinor > 0) c.t.redemptions.insert({ id: newId('red'), promotionId: promoRow.id, userId: user.id, orderId, amountMinor: quote.discountMinor, status: 'reserved', createdAt: now() });
          if (voucherRow && quote.voucherMinor > 0) { // atomic debit: the WHERE clause makes double-spend impossible
            const res = c.db.prepare('UPDATE vouchers SET balance_minor = balance_minor - ?, status = CASE WHEN balance_minor - ? = 0 THEN \'depleted\' ELSE status END WHERE id = ? AND balance_minor >= ?').run(quote.voucherMinor, quote.voucherMinor, voucherRow.id, quote.voucherMinor);
            if (res.changes !== 1) throw new HttpError(409, 'VOUCHER_BALANCE_CHANGED', 'The voucher balance changed. Please review your order and try again.');
            c.t.voucherLedger.insert({ id: newId('vle'), voucherId: voucherRow.id, deltaMinor: -quote.voucherMinor, kind: 'redeem', orderId, note: 'Applied at checkout', createdAt: now() });
          }
        })();
      } catch (e) { if (e instanceof HttpError) throw e; const again = c.t.orders.find({ userId: user.id, idempotencyKey: key }); if (again) return view(again); throw e; }

      if (quote.totalMinor === 0) { await settle(orderId, 'success'); return view(c.t.orders.get(orderId)); }

      let lastErr: unknown = null;
      for (const p of providers) {
        const txId = newId('txn');
        try {
          const res = await p.initiate({ reference: txId, amountMinor: quote.totalMinor, currency: quote.currency, method, customer: { email: user.email, name: user.name }, returnUrl: `${c.env.WEB_URL}/billing?order=${orderId}`, metadata: { orderId }, idempotencyKey: txId });
          c.t.transactions.insert({ id: txId, orderId, userId: user.id, provider: p.id, method, amountMinor: quote.totalMinor, currency: quote.currency, status: 'pending', providerRef: res.providerRef, redirectUrl: res.redirectUrl ?? null, refundedMinor: 0, createdAt: now(), updatedAt: now() });
          c.audit.record(user, req, { action: 'payment.initiated', entityType: 'order', entityId: orderId, meta: { provider: p.id, method, amountMinor: quote.totalMinor } });
          return view(c.t.orders.get(orderId));
        } catch (e) { lastErr = e; c.log.warn({ provider: p.id, err: (e as Error).message }, 'provider initiation failed, trying next'); }
      }
      c.db.transaction(() => { c.t.orders.update(orderId, { status: 'failed', updatedAt: now() }); releaseOrder(c, c.t.orders.get(orderId)); })();
      void lastErr; throw new HttpError(502, 'PAYMENT_UNAVAILABLE', 'We could not start the payment with any provider. You have not been charged.');
    } });

  const txDto = (t: any): TransactionDto => ({ id: t.id, orderId: t.orderId, userId: t.userId, userEmail: t.userEmail, provider: t.provider, method: t.method, amountMinor: t.amountMinor, currency: t.currency, status: t.status, providerRef: t.providerRef, refundedMinor: t.refundedMinor, failureReason: t.failureReason, createdAt: t.createdAt, updatedAt: t.updatedAt });
  r.add({ method: 'GET', path: '/payments/transactions', summary: 'My transactions', tag: 'Payments', module: pay, handler: ({ user }) => fromRows(c.db.prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').all(user.id)).map(txDto) });

  r.add({ method: 'GET', path: '/payments/orders/:id/receipt', summary: 'Receipt for a paid order', tag: 'Payments', module: pay, params: z.object({ id: z.string() }), handler: ({ params, user }): Receipt => {
    const o = c.t.orders.get(params.id); if (!o || o.userId !== user.id || o.status !== 'paid') throw notFound('Receipt');
    const tx = c.db.prepare('SELECT method FROM transactions WHERE order_id = ? ORDER BY created_at DESC LIMIT 1').get(o.id) as { method: string } | undefined; const u = c.t.users.get(o.userId);
    return { number: o.receiptNumber, orderId: o.id, issuedAt: o.updatedAt, customer: { name: u.name, email: u.email }, currency: o.currency, lines: o.lines, subtotalMinor: o.subtotalMinor, discountMinor: o.discountMinor, feeMinor: o.feeMinor, taxMinor: o.taxMinor, voucherMinor: o.voucherMinor, totalMinor: o.totalMinor, method: tx?.method ?? null, status: o.status };
  } });

  // Provider webhooks authenticate by signature, not by session. The raw body is preserved by the JSON/form parsers.
  r.add({ method: 'POST', path: '/payments/webhooks/:provider', summary: 'Provider webhook receiver (signature-verified, replay-safe)', tag: 'Payments', auth: 'public', module: pay, rateLimit: { max: 120, timeWindow: '1 minute' }, params: z.object({ provider: z.string() }), handler: ({ params, req }) => processWebhook(params.provider, (req as any).rawBody ?? '', req.headers) });

  // Sandbox hosted-page backend: hard-disabled in production unless explicitly allowed for staging demos.
  const sandboxTx = (ref: string, user: AuthUser) => {
    if (c.env.NODE_ENV === 'production' && !c.env.ALLOW_SANDBOX_IN_PRODUCTION) throw notFound('Payment session');
    const p = c.providers.find((x) => x.id === 'sandbox'); const enabled = c.settings.payments().providers.some((x) => x.id === 'sandbox' && x.enabled);
    const tx = c.t.transactions.find({ providerRef: ref });
    if (!p || !enabled || !tx || tx.provider !== 'sandbox' || tx.userId !== user.id) throw notFound('Payment session');
    return tx;
  };
  r.add({ method: 'GET', path: '/payments/sandbox/:ref', summary: 'Sandbox payment session', tag: 'Payments', module: pay, params: z.object({ ref: z.string() }), handler: ({ params, user }) => { const tx = sandboxTx(params.ref, user); return { providerRef: tx.providerRef, amountMinor: tx.amountMinor, currency: tx.currency, method: tx.method, status: tx.status }; } });
  r.add({ method: 'POST', path: '/payments/sandbox/:ref/complete', summary: 'Complete a sandbox payment (success or failure)', tag: 'Payments', module: pay, params: z.object({ ref: z.string() }), body: z.object({ outcome: z.enum(['success', 'failure']) }), handler: async ({ params, body, user }) => {
    const tx = sandboxTx(params.ref, user);
    const raw = JSON.stringify({ eventId: `evt_${randomBytes(8).toString('hex')}`, type: body.outcome === 'success' ? 'payment.succeeded' : 'payment.failed', providerRef: tx.providerRef, amountMinor: tx.amountMinor });
    await processWebhook('sandbox', raw, { [SANDBOX_SIGNATURE_HEADER]: signSandboxPayload(c.env.PAYMENTS_SANDBOX_SECRET, raw) });
    return { status: c.t.transactions.get(tx.id).status, orderId: tx.orderId };
  } });

  // ---------- admin: payments ----------
  r.add({ method: 'GET', path: '/admin/transactions', summary: 'All transactions', tag: 'Admin · Payments', auth: { permission: 'payment.view' }, module: pay, query: pageQuery.extend({ status: z.string().optional(), q: z.string().trim().max(100).optional() }), handler: ({ query: q }) => {
    const where: string[] = []; const args: unknown[] = [];
    if (q.status) { where.push('t.status = ?'); args.push(q.status); }
    if (q.q) { where.push('(u.email LIKE ? OR t.provider_ref LIKE ? OR t.id LIKE ?)'); args.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (c.db.prepare(`SELECT COUNT(*) n FROM transactions t JOIN users u ON u.id = t.user_id ${w}`).get(...(args as any[])) as { n: number }).n;
    return paged(fromRows(c.db.prepare(`SELECT t.*, u.email user_email FROM transactions t JOIN users u ON u.id = t.user_id ${w} ORDER BY t.created_at DESC LIMIT ? OFFSET ?`).all(...(args as any[]), q.pageSize, offset(q))).map(txDto), q.page, q.pageSize, total);
  } });

  r.add({ method: 'POST', path: '/admin/transactions/:id/refund', summary: 'Refund a transaction (full or partial)', tag: 'Admin · Payments', auth: { permission: 'payment.refund' }, module: pay, params: z.object({ id: z.string() }),
    body: z.object({ amountMinor: z.number().int().min(1), reason: z.string().trim().min(3).max(300) }), handler: async ({ params, body, user, req }) => {
      const tx = c.t.transactions.get(params.id); if (!tx) throw notFound('Transaction');
      if (!['succeeded', 'partially_refunded'].includes(tx.status)) throw conflict('Only successful payments can be refunded.', 'NOT_REFUNDABLE');
      const p = c.providers.find((x) => x.id === tx.provider); if (!p?.refund) throw conflict('This provider does not support refunds.', 'REFUND_UNSUPPORTED');
      const refundId = newId('rfd');
      // Atomically reserve the refund amount before calling the provider to prevent concurrent double refunds.
      c.db.transaction(() => {
        const reserved = c.db.prepare("UPDATE transactions SET refunded_minor = refunded_minor + ?, updated_at = ? WHERE id = ? AND status IN ('succeeded', 'partially_refunded') AND refunded_minor + ? <= amount_minor").run(body.amountMinor, now(), tx.id, body.amountMinor);
        if (reserved.changes !== 1) {
          const fresh = c.t.transactions.get(tx.id)!;
          if (!['succeeded', 'partially_refunded'].includes(fresh.status)) throw conflict('Only successful payments can be refunded.', 'NOT_REFUNDABLE');
          throw badRequest(`The maximum refundable amount is ${fresh.amountMinor - fresh.refundedMinor}.`);
        }
        c.t.refunds.insert({ id: refundId, transactionId: tx.id, amountMinor: body.amountMinor, reason: body.reason, providerRef: null, status: 'pending', createdBy: user.id, createdAt: now() });
      })();
      let res: { providerRef: string; status: 'processed' | 'pending' };
      try {
        res = await p.refund(tx.providerRef, body.amountMinor, body.reason, refundId);
      } catch (e) {
        c.db.transaction(() => {
          c.db.prepare(`UPDATE transactions
            SET refunded_minor = MAX(0, refunded_minor - ?),
                status = CASE
                  WHEN MAX(0, refunded_minor - ?) = 0 THEN 'succeeded'
                  WHEN MAX(0, refunded_minor - ?) < amount_minor THEN 'partially_refunded'
                  ELSE status
                END,
                updated_at = ?
            WHERE id = ?`).run(body.amountMinor, body.amountMinor, body.amountMinor, now(), tx.id);
          c.t.refunds.update(refundId, { status: 'failed' });
        })();
        throw e;
      }
      const after = c.db.transaction(() => {
        c.t.refunds.update(refundId, { providerRef: res.providerRef, status: res.status });
        const fresh = c.t.transactions.get(tx.id)!;
        if (res.status === 'processed') {
          const nextStatus = refundStatus(fresh.amountMinor, fresh.refundedMinor);
          c.t.transactions.update(tx.id, { status: nextStatus, updatedAt: now() });
          c.t.ledger.insert({ id: newId('led'), kind: 'refund', transactionId: tx.id, orderId: tx.orderId, amountMinor: -body.amountMinor, currency: tx.currency, createdAt: now() });
          return c.t.transactions.get(tx.id)!;
        }
        return fresh;
      })();
      c.audit.record(user, req, { action: 'payment.refunded', entityType: 'transaction', entityId: tx.id, before: { refundedMinor: tx.refundedMinor, status: tx.status }, after: { refundedMinor: after.refundedMinor, status: after.status }, meta: { reason: body.reason, amountMinor: body.amountMinor, providerStatus: res.status } });
      await c.notify.notify(tx.userId, { type: 'refund', title: 'A refund was issued', body: 'Your refund is on its way.', link: '/billing' });
      return txDto(after);
    } });

  r.add({ method: 'GET', path: '/admin/payment-providers', summary: 'Providers, capabilities and configuration state', tag: 'Admin · Payments', auth: { permission: 'payment.view' }, module: pay, handler: (): ProviderInfo[] => {
    const ps = c.settings.payments();
    const live: ProviderInfo[] = c.providers.map((p) => { const s = ps.providers.find((x) => x.id === p.id); return { id: p.id, name: p.name, implemented: true, enabled: !!s?.enabled, priority: s?.priority ?? 0, configured: p.isConfigured(), methods: p.capabilities.methods, currencies: p.capabilities.currencies, refunds: p.capabilities.refunds }; });
    return [...live, ...ADAPTER_READY_PROVIDERS.map((p) => ({ id: p.id, name: p.name, implemented: false, enabled: false, priority: 0, configured: false, methods: [], currencies: [], refunds: false }))];
  } });

  // ---------- admin: promotions & vouchers ----------
  const promoBody = z.object({
    code: z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9_-]+$/), label: z.string().trim().max(80).default(''), type: z.enum(['percent', 'fixed']), value: z.number().int().min(1), currency: z.string().length(3).nullable().default(null),
    minSpendMinor: z.number().int().min(0).default(0), maxDiscountMinor: z.number().int().min(1).nullable().default(null), startsAt: z.string().datetime().nullable().default(null), expiresAt: z.string().datetime().nullable().default(null),
    maxRedemptions: z.number().int().min(1).nullable().default(null), perUserLimit: z.number().int().min(1).nullable().default(null), stackable: z.boolean().default(false), active: z.boolean().default(true), newCustomersOnly: z.boolean().default(false),
  }).superRefine((v, ctx) => { if (v.type === 'percent' && v.value > 100) ctx.addIssue({ code: 'custom', path: ['value'], message: 'A percentage cannot exceed 100.' }); if (v.type === 'fixed' && !v.currency) ctx.addIssue({ code: 'custom', path: ['currency'], message: 'Fixed discounts need a currency.' }); });
  const promoDto = (p: any) => ({ ...p, stackable: !!p.stackable, active: !!p.active, newCustomersOnly: !!p.newCustomersOnly, redemptions: (c.db.prepare("SELECT COUNT(*) n FROM promotion_redemptions WHERE promotion_id = ? AND status IN ('reserved','confirmed')").get(p.id) as { n: number }).n });

  r.add({ method: 'GET', path: '/admin/promotions', summary: 'Coupons and promo codes', tag: 'Admin · Promotions', auth: { permission: 'promotion.view' }, module: promo, handler: () => fromRows(c.db.prepare('SELECT * FROM promotions ORDER BY created_at DESC').all()).map(promoDto) });
  r.add({ method: 'POST', path: '/admin/promotions', summary: 'Create a coupon', tag: 'Admin · Promotions', auth: { permission: 'promotion.manage' }, module: promo, body: promoBody, handler: ({ body, user, req }) => {
    if (c.t.promotions.find({ code: body.code })) throw conflict('That code already exists.');
    const pid = newId('prm'); c.t.promotions.insert({ id: pid, ...body, createdBy: user.id, createdAt: now() });
    c.audit.record(user, req, { action: 'promotion.created', entityType: 'promotion', entityId: pid, after: body }); return created(promoDto(c.t.promotions.get(pid)));
  } });
  r.add({ method: 'PATCH', path: '/admin/promotions/:id', summary: 'Edit or deactivate a coupon', tag: 'Admin · Promotions', auth: { permission: 'promotion.manage' }, module: promo, params: z.object({ id: z.string() }), body: promoBody.innerType().partial(), handler: ({ params, body, user, req }) => {
    const p = c.t.promotions.get(params.id); if (!p) throw notFound('Promotion');
    const merged = { ...p, ...body };
    if (merged.type === 'percent' && merged.value > 100) throw new HttpError(422, 'VALIDATION_ERROR', 'A percentage cannot exceed 100.', [{ path: 'value', message: 'A percentage cannot exceed 100.' }]);
    if (merged.type === 'fixed' && !merged.currency) throw new HttpError(422, 'VALIDATION_ERROR', 'Fixed discounts need a currency.', [{ path: 'currency', message: 'Fixed discounts need a currency.' }]);
    if (body.code && body.code.toLowerCase() !== String(p.code).toLowerCase() && c.t.promotions.find({ code: body.code })) throw conflict('That code already exists.');
    try { c.t.promotions.update(p.id, body); } catch (e) { if (isUniqueError(e)) throw conflict('That code already exists.'); throw e; }
    c.audit.record(user, req, { action: 'promotion.updated', entityType: 'promotion', entityId: p.id, before: p, after: body }); return promoDto(c.t.promotions.get(p.id));
  } });

  const voucherDto = (v: any) => ({ id: v.id, code: v.code, kind: v.kind, currency: v.currency, initialMinor: v.initialMinor, balanceMinor: v.balanceMinor, ownerEmail: v.ownerId ? c.t.users.get(v.ownerId)?.email ?? null : null, expiresAt: v.expiresAt, status: v.expiresAt && new Date(v.expiresAt) <= new Date() ? 'expired' : v.status, createdAt: v.createdAt });
  r.add({ method: 'GET', path: '/admin/vouchers', summary: 'Gift vouchers and store credit', tag: 'Admin · Promotions', auth: { permission: 'promotion.view' }, module: promo, handler: () => fromRows(c.db.prepare('SELECT * FROM vouchers ORDER BY created_at DESC').all()).map(voucherDto) });
  r.add({ method: 'POST', path: '/admin/vouchers', summary: 'Issue a gift voucher or store credit', tag: 'Admin · Promotions', auth: { permission: 'promotion.manage' }, module: promo,
    body: z.object({ code: z.string().trim().min(4).max(40).regex(/^[A-Za-z0-9_-]+$/).optional(), kind: z.enum(['gift', 'credit']), currency: z.string().length(3), amountMinor: z.number().int().min(100).max(100_000_000), ownerEmail: z.string().email().optional(), expiresAt: z.string().datetime().nullable().optional() }), handler: ({ body, user, req }) => {
      let ownerId: string | null = null;
      if (body.kind === 'credit') { const o = body.ownerEmail ? c.t.users.find({ email: body.ownerEmail.toLowerCase() }) : null; if (!o) throw badRequest('Store credit must be issued to an existing customer email.'); ownerId = o.id; }
      const code = body.code ?? `GC-${randomBytes(2).toString('hex').toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
      if (c.t.vouchers.find({ code })) throw conflict('That voucher code already exists.');
      const vid = newId('vch');
      c.db.transaction(() => {
        c.t.vouchers.insert({ id: vid, code, kind: body.kind, currency: body.currency, initialMinor: body.amountMinor, balanceMinor: body.amountMinor, ownerId, expiresAt: body.expiresAt ?? null, status: 'active', createdBy: user.id, createdAt: now() });
        c.t.voucherLedger.insert({ id: newId('vle'), voucherId: vid, deltaMinor: body.amountMinor, kind: 'issue', note: `Issued by ${user.email}`, createdAt: now() });
      })();
      c.audit.record(user, req, { action: 'voucher.issued', entityType: 'voucher', entityId: vid, after: { kind: body.kind, currency: body.currency, amountMinor: body.amountMinor, owner: body.ownerEmail } });
      return created(voucherDto(c.t.vouchers.get(vid)));
    } });

  void forbidden;
  return r;
}
