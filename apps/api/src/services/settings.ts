import type { Db } from '@solucien/database';
import { now } from '@solucien/database';
import { AUTH_METHODS, DEFAULT_CATEGORIES, defaultBrand, defaultModules, defaultPaymentSettings, defaultRegional, type Env, type ModuleId, type ModuleFlags, type Brand, type Regional, type PaymentSettings } from '@solucien/config';

export const defaultAuthSettings = (): Record<string, boolean> => ({ password: true, google: true, microsoft: false, apple: false, facebook: false, phone_otp: false });

export class SettingsService {
  constructor(private db: Db, private env: Env) {}
  get<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key) as { value_json: string } | undefined;
    if (!row) return fallback;
    try { return JSON.parse(row.value_json) as T; } catch { return fallback; }
  }
  set(key: string, value: unknown, actorId: string | null) {
    this.db.prepare(`INSERT INTO settings (key, value_json, updated_at, updated_by) VALUES (?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .run(key, JSON.stringify(value), now(), actorId);
  }
  modules(): ModuleFlags { return { ...defaultModules(), ...this.get<Partial<ModuleFlags>>('modules', {}) }; }
  moduleEnabled(id: ModuleId): boolean { return !!this.modules()[id]; }
  brand(): Brand { return { ...defaultBrand(), ...this.get<Partial<Brand>>('brand', {}) }; }
  regional(): Regional { return { ...defaultRegional(), ...this.get<Partial<Regional>>('regional', {}) }; }
  categories(): string[] { return this.get<string[]>('categories', DEFAULT_CATEGORIES); }
  auth(): Record<string, boolean> { return { ...defaultAuthSettings(), ...this.get<Record<string, boolean>>('auth', {}), password: true }; }
  payments(): PaymentSettings {
    const merged = { ...defaultPaymentSettings(), ...this.get<Partial<PaymentSettings>>('payments', {}) };
    if (this.env.NODE_ENV === 'production') {
      merged.providers = merged.providers.map((p) => (p.id === 'sandbox' ? { ...p, enabled: false } : p));
    }
    return merged;
  }
  authMethodList() {
    const s = this.auth();
    return (Object.keys(AUTH_METHODS) as Array<keyof typeof AUTH_METHODS>).map((id) => ({ id, label: AUTH_METHODS[id].label, enabled: !!s[id], implemented: AUTH_METHODS[id].implemented }));
  }
}
