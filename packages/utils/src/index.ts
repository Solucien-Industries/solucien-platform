/** Small, dependency-free helpers shared by the API and both front-ends. */

export function newId(prefix: string): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += b.toString(36).padStart(2, '0');
  return `${prefix}_${s.slice(0, 18)}`;
}

export function slugify(input: string, max = 48): string {
  return (
    input
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max)
      .replace(/-+$/g, '') || 'item'
  );
}

/** Amounts are always integers in minor units (cents). */
export function formatMoney(minor: number, currency = 'USD', locale = 'en-US'): string {
  const digits = ZERO_DECIMAL.has(currency) ? 0 : 2;
  const value = ZERO_DECIMAL.has(currency) ? minor : minor / 100;
  return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}
export const ZERO_DECIMAL = new Set(['JPY', 'UGX', 'RWF', 'XOF', 'XAF']);
export function minorFactor(currency = 'USD'): number { return ZERO_DECIMAL.has(currency) ? 1 : 100; }
export function toMinor(amount: number | string, currency = 'USD'): number { return Math.round(Number(amount || 0) * minorFactor(currency)); }
export function fromMinor(minor: number, currency = 'USD'): number { return minor / minorFactor(currency); }

export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const diff = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (abs < 45) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  if (abs < 86400 * 365) return rtf.format(Math.round(diff / (86400 * 30)), 'month');
  return rtf.format(Math.round(diff / (86400 * 365)), 'year');
}

export function formatDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(d);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1]![0]! : '')).toUpperCase() || '?';
}

export function titleCase(s: string): string {
  return s.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  const wrapped = (...a: A) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

export function safeJsonParse<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

export function maskSecret(s: string | null | undefined): string {
  if (!s) return '';
  return s.length <= 8 ? '••••••••' : `••••••••${s.slice(-4)}`;
}

export function unique<T>(xs: T[]): T[] { return [...new Set(xs)]; }
export function sleep(ms: number) { return new Promise<void>((r) => setTimeout(r, ms)); }
export function assertNever(x: never): never { throw new Error(`Unexpected value: ${String(x)}`); }
export function pick<T extends object, K extends keyof T>(o: T, keys: K[]): Pick<T, K> {
  const out = {} as Pick<T, K>; for (const k of keys) if (k in o) out[k] = o[k]; return out;
}
