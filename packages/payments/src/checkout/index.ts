import type { MethodId } from '../methods';
import type { PaymentProvider } from '../providers/types';

export interface QuoteInput {
  lines: Array<{ amountMinor: number; quantity: number }>;
  discountMinor: number; feePercent: number; feeFixedMinor: number; taxRatePercent: number; voucherAvailableMinor: number;
}
export interface QuoteResult { subtotalMinor: number; discountMinor: number; feeMinor: number; taxMinor: number; voucherMinor: number; totalMinor: number }

/** Steps 1–3 and the value-carrying credit of the checkout orchestration. Integer arithmetic only. */
export function computeQuote(i: QuoteInput): QuoteResult {
  const subtotalMinor = i.lines.reduce((s, l) => s + l.amountMinor * l.quantity, 0);
  const discountMinor = Math.max(0, Math.min(i.discountMinor, subtotalMinor));
  const base = subtotalMinor - discountMinor;
  const feeMinor = base > 0 ? Math.round((base * i.feePercent) / 100) + i.feeFixedMinor : 0;
  const taxMinor = Math.round(((base + feeMinor) * i.taxRatePercent) / 100);
  const gross = base + feeMinor + taxMinor;
  const voucherMinor = Math.max(0, Math.min(i.voucherAvailableMinor, gross));
  return { subtotalMinor, discountMinor, feeMinor, taxMinor, voucherMinor, totalMinor: gross - voucherMinor };
}

export interface ProviderSetting { id: string; enabled: boolean; priority: number }
/** Step 4: eligible providers for a method, best first, honouring configuration, capability and fallback order. */
export function routeProviders(opts: { method: MethodId; currency: string; country?: string; providers: PaymentProvider[]; settings: ProviderSetting[] }): PaymentProvider[] {
  return opts.providers
    .filter((p) => {
      const s = opts.settings.find((x) => x.id === p.id);
      const c = p.capabilities;
      return !!s?.enabled && p.isConfigured() && c.methods.includes(opts.method) && c.currencies.includes(opts.currency)
        && (!opts.country || c.countries.includes('*') || c.countries.includes(opts.country));
    })
    .sort((a, b) => (opts.settings.find((x) => x.id === b.id)!.priority) - (opts.settings.find((x) => x.id === a.id)!.priority));
}
