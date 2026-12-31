/** Payment METHODS: how the customer pays. Independent of who processes the payment. */
export type MethodId = 'card' | 'mobile_money' | 'bank_transfer' | 'crypto' | 'wallet' | 'voucher' | 'account_balance';
export interface PaymentMethod { id: MethodId; label: string; description: string; countries?: string[] }

export const METHODS: Record<MethodId, PaymentMethod> = {
  card: { id: 'card', label: 'Card', description: 'Credit or debit card via a hosted, tokenised form.' },
  mobile_money: { id: 'mobile_money', label: 'Mobile money', description: 'Pay from a mobile wallet (M-Pesa, MTN MoMo and others).', countries: ['KE', 'GH', 'NG', 'ZA'] },
  bank_transfer: { id: 'bank_transfer', label: 'Bank transfer', description: 'Pay by bank transfer or instant EFT.' },
  crypto: { id: 'crypto', label: 'Crypto / stablecoin', description: 'Pay with USDT or USDC.' },
  wallet: { id: 'wallet', label: 'Digital wallet', description: 'Apple Pay, Google Pay and similar.' },
  voucher: { id: 'voucher', label: 'Voucher', description: 'Stored-value voucher or gift card.' },
  account_balance: { id: 'account_balance', label: 'Account balance', description: 'Store credit on your account.' },
};
export const isMethod = (v: string): v is MethodId => v in METHODS;
