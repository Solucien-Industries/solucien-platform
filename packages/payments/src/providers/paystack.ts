import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PaymentProvider, InitiateInput, WebhookEvent, Headers } from './types';
import { WebhookSignatureError } from './types';

const CHANNELS: Record<string, string[]> = { card: ['card'], mobile_money: ['mobile_money'], bank_transfer: ['bank_transfer', 'bank'] };

/** Paystack adapter (hosted checkout). Uses test keys (sk_test_…) for sandbox. */
export class PaystackProvider implements PaymentProvider {
  id = 'paystack'; name = 'Paystack';
  capabilities = {
    methods: ['card', 'mobile_money', 'bank_transfer'] as PaymentProvider['capabilities']['methods'],
    currencies: ['NGN', 'GHS', 'ZAR', 'KES', 'USD'], countries: ['NG', 'GH', 'ZA', 'KE'], refunds: true,
  };
  constructor(private secretKey?: string, private fetchImpl: typeof fetch = fetch) {}
  isConfigured() { return !!this.secretKey; }
  private async call(path: string, init: RequestInit = {}) {
    const res = await this.fetchImpl(`https://api.paystack.co${path}`, {
      ...init, headers: { Authorization: `Bearer ${this.secretKey}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok || json.status === false) throw new Error(`Paystack error (${res.status})`);
    return json.data;
  }
  async initiate(i: InitiateInput) {
    const data = await this.call('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({ email: i.customer.email, amount: i.amountMinor, currency: i.currency, reference: i.reference, callback_url: i.returnUrl, channels: CHANNELS[i.method], metadata: i.metadata }),
    });
    return { providerRef: data.reference as string, status: 'pending' as const, redirectUrl: data.authorization_url as string };
  }
  async verify(ref: string) {
    const d = await this.call(`/transaction/verify/${encodeURIComponent(ref)}`);
    return { status: d.status === 'success' ? ('succeeded' as const) : d.status === 'failed' ? ('failed' as const) : ('pending' as const) };
  }
  parseWebhook(raw: string, headers: Headers): WebhookEvent {
    const sig = String(headers['x-paystack-signature'] ?? '');
    const expected = createHmac('sha512', this.secretKey ?? '').update(raw).digest('hex');
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (!this.secretKey || a.length !== b.length || !timingSafeEqual(a, b)) throw new WebhookSignatureError();
    const body = JSON.parse(raw) as { event: string; data?: { id?: number; reference?: string; transaction_reference?: string; amount?: number; currency?: string } };
    const type =
      body.event === 'charge.success' ? 'payment.succeeded'
        : body.event === 'charge.failed' ? 'payment.failed'
        : body.event.startsWith('refund.') ? 'refund.processed'
        : body.event.startsWith('charge.dispute.') ? 'payment.disputed'
        : 'ignored';
    const data = body.data ?? {};
    const providerRef = String(type === 'refund.processed' ? (data.id ?? data.reference ?? '') : (data.reference ?? data.transaction_reference ?? ''));
    return { eventId: `${body.event}:${data.id ?? providerRef}`, type, providerRef, amountMinor: data.amount, currency: data.currency?.toUpperCase() };
  }
  async refund(ref: string, amountMinor: number, reason: string, idempotencyKey?: string) {
    const d = await this.call('/refund', {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify({ transaction: ref, amount: amountMinor, customer_note: reason }),
    });
    return { providerRef: String(d.id ?? ref), status: d.status === 'processed' ? ('processed' as const) : ('pending' as const) };
  }
}
