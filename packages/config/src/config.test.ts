import { describe, it, expect } from 'vitest';
import { loadEnv, defaultModules } from './index';

describe('config', () => {
  it('loads development defaults', () => { expect(loadEnv({}).PORT).toBe(4000); });
  it('refuses unsafe production configuration', () => {
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/SECRETS_ENCRYPTION_KEY/);
    expect(() => loadEnv({ NODE_ENV: 'production', SECRETS_ENCRYPTION_KEY: 'x'.repeat(40), PAYMENTS_SANDBOX_SECRET: 'prod-secret', CORS_ORIGINS: '*' })).toThrow(/CORS/);
  });
  it('refuses sandbox provisioning in production unless explicitly allowed', () => {
    const base = { NODE_ENV: 'production', SECRETS_ENCRYPTION_KEY: 'k'.repeat(40), PAYMENTS_SANDBOX_SECRET: 'prod-secret', CORS_ORIGINS: 'https://app.example.com' };
    expect(() => loadEnv(base)).toThrow(/simulated repositories/);
    expect(loadEnv({ ...base, GITHUB_MODE: 'live' }).GITHUB_MODE).toBe('live');
    expect(loadEnv({ ...base, ALLOW_SANDBOX_IN_PRODUCTION: 'true' }).GITHUB_MODE).toBe('sandbox');
  });
  it('enables all modules by default', () => { expect(Object.values(defaultModules()).every(Boolean)).toBe(true); });
});
