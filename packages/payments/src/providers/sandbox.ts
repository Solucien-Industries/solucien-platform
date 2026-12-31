import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PaymentProvider, InitiateInput, WebhookEvent, Headers } from './types';
import { WebhookSignatureError } from './types';

export const SANDBOX_SIGNATURE_HEADER = 'x-sandbox-signature';
export function signSandboxPayload(secret: string, raw: string) { return createHmac('sha256', secret).update(raw).digest('hex'); }

/**
 * Fully working test provider. No money moves. Its "hosted page" lives in the Web app and posts the outcome
 * back through the same signed-webhook pipeline real providers use.
 */
export class SandboxProvider implements PaymentProvider {
  id = 'sandbox'; name = 'Sandbox (test mode)';
  capabilities = {
    methods: ['card', 'mobile_money', 'bank_transfer', 'crypto', 'wallet'] as PaymentProvider['capabilities']['methods'],
    currencies: ['USD', 'ZAR', 'NGN', 'KES', 'GHS', 'EUR', 'GBP'], countries: ['*'], refunds: true,
  };
  constructor(private secret: string, private webUrl: string) {}
  isConfigured() { return true; }
  async initiate(i: InitiateInput) {
    const providerRef = `sbx_${randomBytes(9).toString('base64url')}`;
    return { providerRef, status: 'pending' as const, redirectUrl: `${this.webUrl}/pay/sandbox/${providerRef}?return=${encodeURIComponent(i.returnUrl)}` };
  }
  async verify() { return { status: 'pending' as const }; }
  parseWebhook(raw: string, headers: Headers): WebhookEvent {
    const sig = String(headers[SANDBOX_SIGNATURE_HEADER] ?? '');
    const expected = signSandboxPayload(this.secret, raw);
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new WebhookSignatureError();
    return JSON.parse(raw) as WebhookEvent;
  }
  async refund(ref: string) { return { providerRef: `${ref}_refund_${randomBytes(4).toString('hex')}`, status: 'processed' as const }; }
}
