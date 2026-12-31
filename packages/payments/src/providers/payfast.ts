import { createHash, timingSafeEqual } from 'node:crypto';
import type { PaymentProvider, InitiateInput, WebhookEvent, Headers } from './types';
import { WebhookSignatureError } from './types';

const pfEncode = (v: string) => encodeURIComponent(v.trim()).replace(/%20/g, '+');

export function signPayFastParams(params: Record<string, string>, passphrase?: string): string {
  const parts = Object.entries(params)
    .filter(([k, v]) => k !== 'signature' && v !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${pfEncode(v)}`);
  if (passphrase) parts.push(`passphrase=${pfEncode(passphrase)}`);
  return createHash('md5').update(parts.join('&')).digest('hex');
}

export interface PayFastConfig {
  merchantId?: string;
  merchantKey?: string;
  passphrase?: string;
  sandbox?: boolean;
  notifyUrl?: string;
}

/** South African PayFast hosted-checkout adapter (ZAR cards, Instant EFT, SnapScan). */
export class PayFastProvider implements PaymentProvider {
  id = 'payfast';
  name = 'PayFast';
  capabilities = {
    methods: ['card', 'bank_transfer'] as PaymentProvider['capabilities']['methods'],
    currencies: ['ZAR'],
    countries: ['ZA'],
    refunds: false,
  };
  constructor(private cfg: PayFastConfig) {}
  isConfigured() { return !!(this.cfg.merchantId && this.cfg.merchantKey); }

  private endpoint() {
    return this.cfg.sandbox === false ? 'https://www.payfast.co.za/eng/process' : 'https://sandbox.payfast.co.za/eng/process';
  }

  async initiate(i: InitiateInput) {
    if (!this.isConfigured()) throw new Error('PayFast is not configured');
    const amount = (i.amountMinor / 100).toFixed(2);
    const params: Record<string, string> = {
      merchant_id: this.cfg.merchantId!,
      merchant_key: this.cfg.merchantKey!,
      return_url: i.returnUrl,
      cancel_url: i.returnUrl,
      ...(this.cfg.notifyUrl ? { notify_url: this.cfg.notifyUrl } : {}),
      email_address: i.customer.email,
      m_payment_id: i.reference,
      amount,
      item_name: `Solucien Order ${i.reference}`,
    };
    params.signature = signPayFastParams(params, this.cfg.passphrase);
    const qs = Object.entries(params).map(([k, v]) => `${k}=${pfEncode(v)}`).join('&');
    return { providerRef: i.reference, status: 'pending' as const, redirectUrl: `${this.endpoint()}?${qs}` };
  }

  async verify() {
    // PayFast status confirmation is delivered asynchronously via signed ITN webhook.
    return { status: 'pending' as const };
  }

  parseWebhook(rawBody: string, _headers: Headers): WebhookEvent {
    if (!this.isConfigured()) throw new WebhookSignatureError();
    const params: Record<string, string> = {};
    if (rawBody.trim().startsWith('{')) {
      const obj = JSON.parse(rawBody) as Record<string, unknown>;
      for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null) params[k] = String(v);
    } else {
      const sp = new URLSearchParams(rawBody);
      for (const [k, v] of sp.entries()) params[k] = v;
    }
    const sig = String(params.signature ?? '');
    const expected = signPayFastParams(params, this.cfg.passphrase);
    const a = Buffer.from(sig.toLowerCase()), b = Buffer.from(expected.toLowerCase());
    if (!sig || a.length !== b.length || !timingSafeEqual(a, b)) throw new WebhookSignatureError();
    const status = String(params.payment_status ?? '').toUpperCase();
    const type = status === 'COMPLETE' ? 'payment.succeeded' : status === 'CANCELLED' || status === 'FAILED' ? 'payment.failed' : 'ignored';
    const providerRef = params.m_payment_id ?? params.pf_payment_id ?? '';
    const amountMinor = params.amount_gross ? Math.round(Number(params.amount_gross) * 100) : undefined;
    return { eventId: `payfast:${params.pf_payment_id ?? providerRef}:${status}`, type, providerRef, amountMinor };
  }
}
