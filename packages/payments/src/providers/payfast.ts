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
  fetchImpl?: typeof fetch;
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
  private fetchImpl: typeof fetch;
  constructor(private cfg: PayFastConfig) {
    this.fetchImpl = cfg.fetchImpl ?? ((...a) => fetch(...a));
  }
  isConfigured() {
    if (!this.cfg.merchantId || !this.cfg.merchantKey) return false;
    // Live PayFast ITN security requires a passphrase.
    if (this.cfg.sandbox === false && !this.cfg.passphrase) return false;
    return true;
  }

  private host() {
    return this.cfg.sandbox === false ? 'https://www.payfast.co.za' : 'https://sandbox.payfast.co.za';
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
    return { providerRef: i.reference, status: 'pending' as const, redirectUrl: `${this.host()}/eng/process?${qs}` };
  }

  async verify() {
    // PayFast status confirmation is delivered asynchronously via signed ITN webhook + validateItn().
    return { status: 'pending' as const };
  }

  /** Confirms the ITN payload directly with PayFast's validation server (recommended for live mode). */
  async validateItn(rawBody: string): Promise<boolean> {
    if (!this.isConfigured()) return false;
    try {
      const res = await this.fetchImpl(`${this.host()}/eng/query/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: rawBody,
      });
      const text = (await res.text()).trim().toUpperCase();
      return res.ok && text === 'VALID';
    } catch {
      return false;
    }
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
    if (params.merchant_id && params.merchant_id !== this.cfg.merchantId) {
      throw new WebhookSignatureError();
    }
    const sig = String(params.signature ?? '');
    const expected = signPayFastParams(params, this.cfg.passphrase);
    const a = Buffer.from(sig.toLowerCase()), b = Buffer.from(expected.toLowerCase());
    if (!sig || a.length !== b.length || !timingSafeEqual(a, b)) throw new WebhookSignatureError();
    const status = String(params.payment_status ?? '').toUpperCase();
    const type = status === 'COMPLETE' ? 'payment.succeeded' : status === 'CANCELLED' || status === 'FAILED' ? 'payment.failed' : 'ignored';
    const providerRef = params.m_payment_id ?? params.pf_payment_id ?? '';
    const amountMinor = params.amount_gross ? Math.round(Number(params.amount_gross) * 100) : undefined;
    return {
      eventId: `payfast:${params.pf_payment_id ?? providerRef}:${status}`,
      type,
      providerRef,
      amountMinor,
      currency: 'ZAR',
      isTest: this.cfg.sandbox !== false,
    };
  }
}
