import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PaymentProvider, InitiateInput, WebhookEvent, Headers } from './types';
import { WebhookSignatureError } from './types';

export interface StripeConfig {
  secretKey?: string;
  webhookSecret?: string;
  toleranceSeconds?: number;
  fetchImpl?: typeof fetch;
}

/** Stripe Checkout adapter (global cards + Apple Pay / Google Pay / Link, SAQ-A hosted redirect). */
export class StripeProvider implements PaymentProvider {
  id = 'stripe';
  name = 'Stripe';
  capabilities = {
    methods: ['card', 'wallet'] as PaymentProvider['capabilities']['methods'],
    currencies: ['USD', 'EUR', 'GBP', 'ZAR'],
    countries: ['*'],
    refunds: true,
  };
  private fetchImpl: typeof fetch;
  private toleranceSeconds: number;
  constructor(private cfg: StripeConfig) {
    this.fetchImpl = cfg.fetchImpl ?? ((...a) => fetch(...a));
    this.toleranceSeconds = cfg.toleranceSeconds ?? 300;
  }
  isConfigured() { return !!this.cfg.secretKey; }

  private async call(path: string, params?: URLSearchParams, method: 'GET' | 'POST' = 'POST', idempotencyKey?: string) {
    const res = await this.fetchImpl(`https://api.stripe.com/v1${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.cfg.secretKey}`,
        ...(params ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: params ? params.toString() : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(`Stripe error (${res.status})`);
    return json;
  }

  async initiate(i: InitiateInput) {
    const p = new URLSearchParams({
      mode: 'payment',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': i.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(i.amountMinor),
      'line_items[0][price_data][product_data][name]': `Solucien Order ${i.reference}`,
      customer_email: i.customer.email,
      client_reference_id: i.reference,
      success_url: i.returnUrl,
      cancel_url: i.returnUrl,
    });
    if (i.metadata) {
      for (const [k, v] of Object.entries(i.metadata)) p.set(`metadata[${k}]`, v);
    }
    const d = await this.call('/checkout/sessions', p, 'POST', i.idempotencyKey ?? i.reference);
    return { providerRef: String(d.id), status: 'pending' as const, redirectUrl: String(d.url) };
  }

  async verify(ref: string) {
    const d = await this.call(`/checkout/sessions/${encodeURIComponent(ref)}`, undefined, 'GET');
    if (d.payment_status === 'paid') return { status: 'succeeded' as const };
    if (d.status === 'expired') return { status: 'failed' as const };
    return { status: 'pending' as const };
  }

  parseWebhook(rawBody: string, headers: Headers): WebhookEvent {
    const secret = this.cfg.webhookSecret;
    if (!secret) throw new WebhookSignatureError();
    const header = String(headers['stripe-signature'] ?? '');
    const parts = header.split(',').map((s) => s.trim());
    const ts = parts.find((p) => p.startsWith('t='))?.slice(2) ?? '';
    const sigs = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
    if (!ts || !sigs.length) throw new WebhookSignatureError();
    const tsNum = Number(ts);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > this.toleranceSeconds) {
      throw new WebhookSignatureError();
    }
    const expected = createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
    const expBuf = Buffer.from(expected.toLowerCase());
    const matched = sigs.some((s) => {
      const b = Buffer.from(s.toLowerCase());
      return b.length === expBuf.length && timingSafeEqual(b, expBuf);
    });
    if (!matched) throw new WebhookSignatureError();
    const body = JSON.parse(rawBody) as { id?: string; type?: string; data?: { object?: any } };
    const obj = body.data?.object ?? {};
    const type =
      body.type === 'checkout.session.completed' && obj.payment_status === 'paid' ? 'payment.succeeded'
        : body.type === 'checkout.session.expired' || body.type === 'payment_intent.payment_failed' ? 'payment.failed'
        : body.type === 'charge.refunded' ? 'refund.processed'
        : body.type === 'charge.dispute.created' ? 'payment.disputed'
        : 'ignored';
    const providerRef = String(obj.id ?? obj.payment_intent ?? '');
    return {
      eventId: `stripe:${body.id ?? providerRef}`,
      type,
      providerRef,
      amountMinor: typeof obj.amount_total === 'number' ? obj.amount_total : typeof obj.amount === 'number' ? obj.amount : undefined,
      currency: typeof obj.currency === 'string' ? obj.currency.toUpperCase() : undefined,
    };
  }

  async refund(ref: string, amountMinor: number, reason: string, idempotencyKey?: string) {
    const p = new URLSearchParams({
      amount: String(amountMinor),
      reason: 'requested_by_customer',
      'metadata[note]': reason.slice(0, 200),
    });
    if (ref.startsWith('cs_')) {
      const session = await this.call(`/checkout/sessions/${encodeURIComponent(ref)}`, undefined, 'GET');
      if (session.payment_intent) p.set('payment_intent', String(session.payment_intent));
      else throw new Error('Stripe session has no payment intent to refund');
    } else {
      p.set('payment_intent', ref);
    }
    const d = await this.call('/refunds', p, 'POST', idempotencyKey);
    return { providerRef: String(d.id ?? ref), status: d.status === 'succeeded' ? ('processed' as const) : ('pending' as const) };
  }
}
