import { z } from 'zod';

/** Optional feature modules. Disabling one disables its routes, jobs and UI. */
export const MODULES = {
  marketplace: { label: 'Template Marketplace', description: 'Catalogue, project provisioning and My Projects.', default: true },
  payments: { label: 'Payments', description: 'Checkout, providers, transactions and refunds.', default: true },
  promotions: { label: 'Promotions', description: 'Coupons, vouchers, gift cards and store credit.', default: true },
  notifications: { label: 'Notifications', description: 'In-app notifications and email delivery.', default: true },
  socialLogin: { label: 'Social sign-in', description: 'OAuth / OIDC sign-in providers.', default: true },
} as const;
export type ModuleId = keyof typeof MODULES;
export type ModuleFlags = Record<ModuleId, boolean>;
export const defaultModules = (): ModuleFlags =>
  Object.fromEntries(Object.entries(MODULES).map(([k, v]) => [k, v.default])) as ModuleFlags;

export const AUTH_METHODS = {
  password: { label: 'Email & password', implemented: true },
  google: { label: 'Google', implemented: true },
  microsoft: { label: 'Microsoft', implemented: false },
  apple: { label: 'Apple', implemented: false },
  facebook: { label: 'Facebook', implemented: false },
  phone_otp: { label: 'Phone (OTP)', implemented: false },
} as const;
export type AuthMethodId = keyof typeof AUTH_METHODS;

export const BrandSchema = z.object({
  name: z.string().min(1).max(60),
  tagline: z.string().max(140),
  primary: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  supportEmail: z.string().email(),
  logoAssetId: z.string().nullable().optional(),
});
export type Brand = z.infer<typeof BrandSchema>;
export const defaultBrand = (): Brand => ({
  name: 'Solucien', tagline: 'Production-ready foundations for software teams.', primary: '#A70B18',
  supportEmail: 'info@solucien.co.za', logoAssetId: null,
});

/** Official public company details sourced from https://www.solucien.co.za/en */
export const COMPANY_INFO = {
  legalName: 'Solucien Industries (Pty) Ltd.',
  registrationNumber: '2018/348725/07',
  websiteUrl: 'https://www.solucien.co.za/en',
  blogUrl: 'https://www.solucien.co.za/en/blog',
  email: 'info@solucien.co.za',
  phone: '+27 12 140 0866',
  phoneHref: 'tel:+27121400866',
  responseTime: 'We typically respond within two business days.',
  summary: 'Custom software, consulting, server migrations, and resilient digital platforms for governments, institutions, and partners across Africa.',
  addressLines: [
    '210 Amarand Avenue',
    'Menlyn Maine Pegasus Building 1',
    'Pretoria, Gauteng, 0181',
    'South Africa',
  ],
  socials: [
    { label: 'Instagram', url: 'https://www.instagram.com/solucien_inc' },
    { label: 'LinkedIn', url: 'https://www.linkedin.com/company/solucien' },
    { label: 'X (Twitter)', url: 'https://twitter.com/solucien_inc' },
    { label: 'GitHub', url: 'https://github.com/Solucien-Industries' },
  ],
  legal: [
    { label: 'Terms & Conditions', url: 'https://www.solucien.co.za/en/terms-and-conditions' },
    { label: 'Privacy & POPIA Policy', url: 'https://www.solucien.co.za/en/privacy-popia' },
    { label: 'Refund & Cancellation', url: 'https://www.solucien.co.za/en/refund-cancellation' },
  ],
  services: [
    { index: '01', title: 'Custom software', description: 'Applications, platforms, and integrations engineered for institutional workflows, users, and compliance requirements.' },
    { index: '02', title: 'Consulting', description: 'Architecture reviews, digital strategy, delivery planning, and technology decisions before committing to a build.' },
    { index: '03', title: 'Server & platform migrations', description: 'Cloud moves, infrastructure upgrades, and legacy system transitions with minimal downtime and clear rollback paths.' },
  ],
  products: [
    { name: 'TikkoTac', description: 'Central Africa super app for delivery, local commerce, and on-demand services.', url: null as string | null },
    { name: 'Futa', description: 'Send and request mobile money on WhatsApp across 10 African countries with operator PIN confirmation.', url: 'https://www.solucien.co.za/en/futa' },
    { name: 'Biso', description: 'Buy, hold, and send USDT/USDC stablecoins in the DRC with transparent upfront fees.', url: 'https://www.biso.app/' },
    { name: 'Nani', description: 'Identity management for KYC, KYB, and KYA verification across African markets.', url: null as string | null },
    { name: 'SolPay', description: 'Payments and financial infrastructure for businesses and consumers at scale.', url: null as string | null },
  ],
  principles: [
    { label: 'Africa-first', detail: 'Grounded in local contexts and realities' },
    { label: 'Institution-ready', detail: 'Built for public systems and trust' },
    { label: 'Research-informed', detail: 'Engineering decisions shaped by evidence' },
    { label: 'Security-led', detail: 'Risk-aware delivery practices' },
    { label: 'Open standards', detail: 'Interoperable by default' },
    { label: 'Long-term', detail: 'Sustainability over quick wins' },
  ],
} as const;

export const RegionalSchema = z.object({
  defaultCurrency: z.string().length(3),
  currencies: z.array(z.string().length(3)).min(1),
  countries: z.array(z.string().length(2)).min(1),
});
export type Regional = z.infer<typeof RegionalSchema>;
export const defaultRegional = (): Regional => ({
  defaultCurrency: 'USD', currencies: ['USD', 'ZAR', 'NGN', 'KES', 'GHS', 'EUR', 'GBP'],
  countries: ['ZA', 'NG', 'KE', 'GH', 'US', 'GB', 'DE'],
});

export const DEFAULT_CATEGORIES = [
  'Websites', 'Web applications', 'Mobile applications', 'Dashboards', 'E-commerce', 'Business systems', 'SaaS', 'Education', 'Booking & scheduling',
];

export const PaymentSettingsSchema = z.object({
  methods: z.array(z.string()),
  providers: z.array(z.object({ id: z.string(), enabled: z.boolean(), priority: z.number().int().min(0).max(100) })),
  feePercent: z.number().min(0).max(30),
  feeFixedMinor: z.number().int().min(0),
  taxRatePercent: z.number().min(0).max(50),
});
export type PaymentSettings = z.infer<typeof PaymentSettingsSchema>;
export const defaultPaymentSettings = (): PaymentSettings => ({
  methods: ['card', 'mobile_money', 'bank_transfer', 'crypto', 'wallet', 'voucher'],
  providers: [{ id: 'sandbox', enabled: true, priority: 100 }, { id: 'paystack', enabled: false, priority: 10 }],
  feePercent: 0, feeFixedMinor: 0, taxRatePercent: 0,
});

/** Public, non-secret configuration delivered to every front-end. */
export interface PublicConfig {
  brand: Brand;
  modules: ModuleFlags;
  authMethods: Array<{ id: AuthMethodId; label: string; enabled: boolean; implemented: boolean }>;
  regional: Regional;
  categories: string[];
  environment: 'development' | 'test' | 'production';
  provisioningMode: 'sandbox' | 'live';
  sourceOrg: string;
  paymentsSandbox: boolean;
}

/** Server environment — validated once at boot. Secrets never leave the server. */
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_PATH: z.string().default('./data/solucien.sqlite'),
  TRUST_PROXY: z.string().default('false'),
  API_URL: z.string().url().default('http://localhost:4000'),
  WEB_URL: z.string().url().default('http://localhost:5173'),
  ADMIN_URL: z.string().url().default('http://localhost:5174'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:5174'),
  SECRETS_ENCRYPTION_KEY: z.string().optional(),
  METRICS_TOKEN: z.string().min(16).optional(),
  SESSION_TTL_HOURS: z.coerce.number().default(24 * 14),
  BOOTSTRAP_ADMIN_EMAIL: z.string().email().optional(),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().optional(),
  SEED_DEMO_DATA: bool.default('false'),
  /** Opt-in: seeds the public Solucien-Industries GitHub repositories without creating demo accounts or fictional templates. */
  SEED_ORG_REPOS: bool.default('false'),
  ALLOW_DEMO_SEED_IN_PRODUCTION: bool.default('false'),
  RATE_LIMIT_MAX: z.coerce.number().default(300),
  // Authentication
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  AUTH_MOCK_PROVIDER: bool.default('false'),
  // GitHub provisioning
  GITHUB_MODE: z.enum(['sandbox', 'live']).default('sandbox'),
  /** Production safety valve: sandbox provisioning creates NO real repositories. Only for staging/demo deployments. */
  ALLOW_SANDBOX_IN_PRODUCTION: bool.default('false'),
  GITHUB_APP_ID: z.string().optional(),
  GITHUB_INSTALLATION_ID: z.string().optional(),
  /** Optional separate installation ID for reading template source repos when split across orgs. */
  GITHUB_SOURCE_INSTALLATION_ID: z.string().optional(),
  GITHUB_PRIVATE_KEY: z.string().optional(),
  /** GitHub organisation that owns the template source repositories. */
  TEMPLATE_SOURCE_ORG: z.string().default('Solucien-Industries'),
  /** Organisation in which customer project repositories are created (private). A dedicated org is recommended. */
  GITHUB_TARGET_ORG: z.string().default('Solucien-Industries'),
  SANDBOX_STAGE_DELAY_MS: z.coerce.number().default(700),
  JOB_TIMEOUT_MS: z.coerce.number().default(10 * 60 * 1000),
  // Security & MFA
  REQUIRE_STAFF_MFA: bool.default('false'),
  // Monitoring & Telemetry
  SENTRY_DSN: z.string().url().optional(),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
  OTEL_SERVICE_NAME: z.string().default('solucien-api'),
  // Payments
  PAYSTACK_SECRET_KEY: z.string().optional(),
  PAYFAST_MERCHANT_ID: z.string().optional(),
  PAYFAST_MERCHANT_KEY: z.string().optional(),
  PAYFAST_PASSPHRASE: z.string().optional(),
  PAYFAST_SANDBOX: bool.default('true'),
  OZOW_SITE_CODE: z.string().optional(),
  OZOW_PRIVATE_KEY: z.string().optional(),
  OZOW_API_KEY: z.string().optional(),
  OZOW_IS_TEST: bool.default('true'),
  YOCO_SECRET_KEY: z.string().optional(),
  YOCO_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  PAYMENTS_MAX_CREDIT_MINOR: z.coerce.number().int().min(1000).default(10_000_000),
  PAYMENTS_SANDBOX_SECRET: z.string().default('sandbox-webhook-secret-change-me'),
  // Push notifications (Web Push VAPID)
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:support@solucien.example'),
  // Mail
  RESEND_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().default('Solucien <no-reply@solucien.example>'),
});
export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const cleaned = Object.fromEntries(Object.entries(source).map(([k, v]) => [k, v === '' ? undefined : v]));
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new Error('Invalid environment configuration:\n' + parsed.error.issues.map((i) => ` - ${i.path.join('.')}: ${i.message}`).join('\n'));
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production') {
    const problems: string[] = [];
    if (!env.SECRETS_ENCRYPTION_KEY) problems.push('SECRETS_ENCRYPTION_KEY is required in production');
    else if (env.SECRETS_ENCRYPTION_KEY.length < 32) problems.push('SECRETS_ENCRYPTION_KEY must be at least 32 characters in production');
    if (env.CORS_ORIGINS.split(',').some((o) => o.trim() === '*')) problems.push('CORS_ORIGINS must not contain "*" in production');
    if (env.AUTH_MOCK_PROVIDER) problems.push('AUTH_MOCK_PROVIDER must be false in production');
    if (env.PAYMENTS_SANDBOX_SECRET === 'sandbox-webhook-secret-change-me') problems.push('PAYMENTS_SANDBOX_SECRET must be changed in production');
    if (env.GITHUB_MODE === 'sandbox' && !env.ALLOW_SANDBOX_IN_PRODUCTION) problems.push('GITHUB_MODE=sandbox would give customers simulated repositories; set GITHUB_MODE=live (docs/github-setup.md) or ALLOW_SANDBOX_IN_PRODUCTION=true for a staging/demo deployment');
    if (env.SEED_DEMO_DATA && !env.ALLOW_DEMO_SEED_IN_PRODUCTION) problems.push('SEED_DEMO_DATA creates well-known demo accounts; refusing in production');
    if (env.PAYFAST_MERCHANT_ID && !env.PAYFAST_PASSPHRASE) problems.push('PAYFAST_PASSPHRASE is required when PAYFAST_MERCHANT_ID is set in production');
    if (env.PAYFAST_MERCHANT_ID && env.PAYFAST_SANDBOX && !env.ALLOW_SANDBOX_IN_PRODUCTION) problems.push('PAYFAST_SANDBOX must be false in production (or set ALLOW_SANDBOX_IN_PRODUCTION=true for staging)');
    if (env.OZOW_SITE_CODE && env.OZOW_IS_TEST && !env.ALLOW_SANDBOX_IN_PRODUCTION) problems.push('OZOW_IS_TEST must be false in production (or set ALLOW_SANDBOX_IN_PRODUCTION=true for staging)');
    if (problems.length) throw new Error('Unsafe production configuration:\n' + problems.map((p) => ` - ${p}`).join('\n'));
  }
  return env;
}
