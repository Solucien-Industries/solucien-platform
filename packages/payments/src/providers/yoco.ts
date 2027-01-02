import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PaymentProvider, InitiateInput, WebhookEvent, Headers } from './types';
import { WebhookSignatureError } from './types';

export interface YocoConfig {
  secretKey?: string;
  webhookSecret?: string;
  toleranceSeconds?: number;
  fetchImpl?: typeof fetch;
}

/** South African Yoco Checkout adapter (ZAR card payments, Svix-signed webhooks with replay window). */
export class YocoProvider implements PaymentProvider {
  id = 'yoco';
  name = 'Yoco';
  capabilities = {
    methods: ['card'] as PaymentProvider['capabilities']['methods'],
    currencies: ['ZAR'],
    countries: ['ZA'],
    refunds: true,
  };
  private fetchImpl: typeof fetch;
  private toleranceSeconds: number;
  constructor(private cfg: YocoConfig) {
    this.fetchImpl = cfg.fetchImpl ?? ((...a) => fetch(...a));
    this.toleranceSeconds = cfg.toleranceSeconds ?? 300;
  }
  isConfigured() { return !!this.cfg.secretKey; }

  private async call(path: string, init: RequestInit = {}, idempotencyKey?: string) {
    const res = await this.fetchImpl(`https://payments.yoco.com/api${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.cfg.secretKey}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        ...(init.headers ?? {}),
      },
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(`Yoco error (${res.status})`);
    return json;
  }

  async initiate(i: InitiateInput) {
    const d = await this.call('/checkouts', {
      method: 'POST',
      body: JSON.stringify({
        amount: i.amountMinor,
        currency: 'ZAR',
        successUrl: i.returnUrl,
        cancelUrl: i.returnUrl,
        failureUrl: i.returnUrl,
        externalId: i.reference,
        metadata: i.metadata,
      }),
    }, i.idempotencyKey ?? i.reference);
    return { providerRef: String(d.id ?? i.reference), status: 'pending' as const, redirectUrl: String(d.redirectUrl) };
  }

  async verify(ref: string) {
    const d = await this.call(`/checkouts/${encodeURIComponent(ref)}`);
    const st = String(d.status ?? '').toLowerCase();
    return { status: st === 'completed' ? ('succeeded' as const) : st === 'failed' || st === 'cancelled' ? ('failed' as const) : ('pending' as const) };
  }

  parseWebhook(rawBody: string, headers: Headers): WebhookEvent {
    const secret = this.cfg.webhookSecret;
    if (!secret) throw new WebhookSignatureError();
    const id = String(headers['webhook-id'] ?? '');
    const ts = String(headers['webhook-timestamp'] ?? '');
    const sigHeader = String(headers['webhook-signature'] ?? '');
    if (!id || !ts || !sigHeader) throw new WebhookSignatureError();
    const tsNum = Number(ts);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > this.toleranceSeconds) {
      throw new WebhookSignatureError();
    }
    const keyBytes = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
    const expected = createHmac('sha256', keyBytes).update(`${id}.${ts}.${rawBody}`).digest('base64');
    const expectedBuf = Buffer.from(expected);
    const matched = sigHeader.split(/\s+/).some((entry) => {
      const sig = entry.replace(/^v\d+,/, '');
      const b = Buffer.from(sig);
      return b.length === expectedBuf.length && timingSafeEqual(b, expectedBuf);
    });
    if (!matched) throw new WebhookSignatureError();
    const body = JSON.parse(rawBody) as { id?: string; type?: string; payload?: { id?: string; amount?: number; currency?: string; metadata?: { checkoutId?: string } } };
    const type =
      body.type === 'payment.succeeded' ? 'payment.succeeded'
        : body.type === 'payment.failed' ? 'payment.failed'
        : body.type === 'refund.succeeded' ? 'refund.processed'
        : body.type === 'payment.disputed' ? 'payment.disputed'
        : 'ignored';
    const providerRef = String(body.payload?.metadata?.checkoutId ?? body.payload?.id ?? '');
    return {
      eventId: `yoco:${body.id ?? providerRef}`,
      type,
      providerRef,
      amountMinor: body.payload?.amount,
      currency: body.payload?.currency?.toUpperCase(),
    };
  }

  async refund(ref: string, amountMinor: number, reason: string, idempotencyKey?: string) {
    const d = await this.call(
      `/checkouts/${encodeURIComponent(ref)}/refund`,
      { method: 'POST', body: JSON.stringify({ amount: amountMinor, reason }) },
      idempotencyKey,
    );
    return { providerRef: String(d.id ?? ref), status: d.status === 'succeeded' ? ('processed' as const) : ('pending' as const) };
  }
}
