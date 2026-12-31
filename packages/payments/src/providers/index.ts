export * from './types';
export * from './sandbox';
export * from './paystack';
export * from './payfast';
export * from './ozow';
export * from './yoco';

/** Providers that are declared (visible in admin) but have no adapter yet. Adding one = implement PaymentProvider and register it. */
export const ADAPTER_READY_PROVIDERS = [
  { id: 'stripe', name: 'Stripe' }, { id: 'flutterwave', name: 'Flutterwave' }, { id: 'pawapay', name: 'pawaPay' },
  { id: 'mtn_momo', name: 'MTN MoMo (direct)' }, { id: 'crypto_processor', name: 'Crypto processor' },
];
