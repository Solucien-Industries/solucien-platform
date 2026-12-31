import type { MethodId } from '../methods';

/** Payment PROVIDERS: who processes the transaction. One method may have many providers and vice versa. */
export interface ProviderCapabilities { methods: MethodId[]; currencies: string[]; countries: string[]; refunds: boolean }
export interface InitiateInput {
  reference: string; amountMinor: number; currency: string; method: MethodId;
  customer: { email: string; name: string }; returnUrl: string; metadata?: Record<string, string>;
}
export interface InitiateResult { providerRef: string; status: 'pending' | 'succeeded' | 'failed'; redirectUrl?: string }
export type WebhookType = 'payment.succeeded' | 'payment.failed' | 'refund.processed' | 'ignored';
export interface WebhookEvent { eventId: string; type: WebhookType; providerRef: string; amountMinor?: number }
export type Headers = Record<string, string | string[] | undefined>;

export interface PaymentProvider {
  id: string; name: string; capabilities: ProviderCapabilities;
  isConfigured(): boolean;
  initiate(input: InitiateInput): Promise<InitiateResult>;
  verify(providerRef: string): Promise<{ status: 'pending' | 'succeeded' | 'failed' }>;
  /** MUST verify the signature against the RAW body and throw on mismatch. */
  parseWebhook(rawBody: string, headers: Headers): WebhookEvent;
  refund?(providerRef: string, amountMinor: number, reason: string): Promise<{ providerRef: string; status: 'processed' | 'pending' }>;
}
export class WebhookSignatureError extends Error { constructor() { super('Invalid webhook signature'); } }
