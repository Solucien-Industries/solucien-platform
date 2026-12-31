import { createHash, timingSafeEqual } from 'node:crypto';
import type { PaymentProvider, InitiateInput, WebhookEvent, Headers } from './types';
import { WebhookSignatureError } from './types';

export interface OzowConfig {
  siteCode?: string;
  privateKey?: string;
  apiKey?: string;
  isTest?: boolean;
  notifyUrl?: string;
}

export function ozowHashCheck(values: string[], privateKey: string): string {
  const input = [...values, privateKey].join('').toLowerCase();
  return createHash('sha512').update(input).digest('hex');
}

/** South African Ozow Instant EFT adapter. */
export class OzowProvider implements PaymentProvider {
  id = 'ozow';
  name = 'Ozow';
  capabilities = {
    methods: ['bank_transfer'] as PaymentProvider['capabilities']['methods'],
    currencies: ['ZAR'],
    countries: ['ZA'],
    refunds: false,
  };
  constructor(private cfg: OzowConfig) {}
  isConfigured() { return !!(this.cfg.siteCode && this.cfg.privateKey); }

  async initiate(i: InitiateInput) {
    if (!this.isConfigured()) throw new Error('Ozow is not configured');
    const amount = (i.amountMinor / 100).toFixed(2);
    const isTest = this.cfg.isTest !== false ? 'true' : 'false';
    const hash = ozowHashCheck(
      [this.cfg.siteCode!, 'ZA', 'ZAR', amount, i.reference, i.reference, i.returnUrl, i.returnUrl, i.returnUrl, this.cfg.notifyUrl ?? i.returnUrl, isTest],
      this.cfg.privateKey!,
    );
    const qs = new URLSearchParams({
      SiteCode: this.cfg.siteCode!,
      CountryCode: 'ZA',
      CurrencyCode: 'ZAR',
      Amount: amount,
      TransactionReference: i.reference,
      BankReference: i.reference,
      CancelUrl: i.returnUrl,
      ErrorUrl: i.returnUrl,
      SuccessUrl: i.returnUrl,
      NotifyUrl: this.cfg.notifyUrl ?? i.returnUrl,
      IsTest: isTest,
      HashCheck: hash,
    });
    return { providerRef: i.reference, status: 'pending' as const, redirectUrl: `https://pay.ozow.com/?${qs.toString()}` };
  }

  async verify() {
    return { status: 'pending' as const };
  }

  parseWebhook(rawBody: string, _headers: Headers): WebhookEvent {
    if (!this.cfg.privateKey || !this.cfg.siteCode) throw new WebhookSignatureError();
    const p = JSON.parse(rawBody) as Record<string, unknown>;
    const str = (k: string) => (p[k] === undefined || p[k] === null ? '' : String(p[k]));
    const provided = str('Hash').toLowerCase();
    const expected = ozowHashCheck(
      [str('SiteCode'), str('TransactionId'), str('TransactionReference'), str('Amount'), str('Status'), str('Optional1'), str('Optional2'), str('Optional3'), str('Optional4'), str('Optional5'), str('CurrencyCode'), str('IsTest'), str('StatusMessage')],
      this.cfg.privateKey,
    ).toLowerCase();
    const a = Buffer.from(provided), b = Buffer.from(expected);
    if (!provided || a.length !== b.length || !timingSafeEqual(a, b)) throw new WebhookSignatureError();
    const st = str('Status').toLowerCase();
    const type = st === 'complete' ? 'payment.succeeded' : st === 'cancelled' || st === 'error' || st === 'abandoned' ? 'payment.failed' : 'ignored';
    const amountMinor = str('Amount') ? Math.round(Number(str('Amount')) * 100) : undefined;
    return { eventId: `ozow:${str('TransactionId') || str('TransactionReference')}:${st}`, type, providerRef: str('TransactionReference'), amountMinor };
  }
}
