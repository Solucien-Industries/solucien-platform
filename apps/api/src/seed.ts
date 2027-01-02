import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '@solucien/auth/server';
import { passwordProblem } from '@solucien/auth';
import { now } from '@solucien/database';
import { newId } from '@solucien/utils';
import type { AppContext } from './context';

export const DEMO_PASSWORD = 'Solucien!Demo2026';
/** Demo data deliberately lives in a fictional org so it can never be confused with real repositories. */
export const DEMO_SOURCE_ORG = 'demo-templates';
const sha = (s: string) => createHash('sha1').update(s).digest('hex');

export async function bootstrap(c: AppContext) {
  const { env, t } = c;
  if (env.BOOTSTRAP_ADMIN_EMAIL && env.BOOTSTRAP_ADMIN_PASSWORD && !t.users.db.prepare("SELECT 1 FROM users WHERE role = 'super_admin'").get()) {
    const problem = passwordProblem(env.BOOTSTRAP_ADMIN_PASSWORD);
    if (problem) throw new Error(`BOOTSTRAP_ADMIN_PASSWORD rejected: ${problem}`);
    const email = env.BOOTSTRAP_ADMIN_EMAIL.toLowerCase(); const existing = t.users.find({ email });
    if (existing) t.users.update(existing.id, { role: 'super_admin', status: 'active', emailVerifiedAt: existing.emailVerifiedAt ?? now() });
    else t.users.insert({ id: newId('usr'), email, name: 'Platform Administrator', passwordHash: await hashPassword(env.BOOTSTRAP_ADMIN_PASSWORD), role: 'super_admin', status: 'active', emailVerifiedAt: now(), failedLogins: 0, createdAt: now(), updatedAt: now() });
    c.log.info({ email }, 'bootstrap super admin ensured');
  }
  if (env.SEED_DEMO_DATA && !c.settings.get('demoSeeded', false)) { await seedDemo(c); c.settings.set('demoSeeded', true, null); c.log.info('demo data seeded'); }
  if ((env.SEED_DEMO_DATA || env.SEED_ORG_REPOS) && !c.settings.get('solucienOrgReposSeeded', false)) { seedOrgRepos(c); c.settings.set('solucienOrgReposSeeded', true, null); c.log.info('Solucien-Industries repositories seeded'); }
  if ((env.SEED_DEMO_DATA || env.SEED_ORG_REPOS) && !c.settings.get('templatePreviewsSeeded', false)) { seedTemplatePreviews(c); c.settings.set('templatePreviewsSeeded', true, null); c.log.info('template preview images seeded'); }
  if (!c.settings.get('growthSeeded', false)) { seedGrowthDefaults(c); c.settings.set('growthSeeded', true, null); c.log.info('plans, help articles, and announcements seeded'); }
}

export function seedGrowthDefaults(c: AppContext) {
  const ts = now();
  const plans = [
    { id: 'pln_solo_monthly', slug: 'solo-all-access', name: 'Solo All-Access', description: 'Unlimited projects across every free and paid template, version upgrade PRs, and email support.', currency: 'ZAR', priceMinor: 49900, interval: 'month', includedSeats: 1, seatPriceMinor: 0 },
    { id: 'pln_team_monthly', slug: 'team-workspace', name: 'Team Workspace', description: 'Shared workspace for up to 5 seats with full catalogue access, role management, and priority support.', currency: 'ZAR', priceMinor: 149900, interval: 'month', includedSeats: 5, seatPriceMinor: 24900 },
  ];
  for (const p of plans) {
    c.db.prepare('INSERT OR IGNORE INTO subscription_plans (id, slug, name, description, currency, price_minor, interval, included_seats, seat_price_minor, active, created_at) VALUES (?,?,?,?,?,?,?,?,?,1,?)')
      .run(p.id, p.slug, p.name, p.description, p.currency, p.priceMinor, p.interval, p.includedSeats, p.seatPriceMinor, ts);
  }
  const articles = [
    { id: 'hlp_getting_started', slug: 'getting-started', title: 'Getting started with your first project', category: 'Getting started', sort: 1, body: 'Choose a template from the marketplace, configure your project name and optional GitHub username, and launch. Provisioning pins your private repository to the exact template commit so upstream changes never break your build.' },
    { id: 'hlp_upgrades', slug: 'upgrading-templates', title: 'How template upgrades work', category: 'Repositories', sort: 2, body: 'When a newer version of a template is published, open your project workspace to inspect the changelog and breaking changes. Click "Open upgrade PR" to create an isolated branch and pull request without overwriting your work.' },
    { id: 'hlp_popia', slug: 'popia-data-export-deletion', title: 'POPIA data export and account deletion', category: 'Privacy & Billing', sort: 3, body: 'Open Account & security at any time to download a complete JSON export of your profile, projects, orders, reviews, and support history, or permanently delete and anonymise your account in line with South African POPIA requirements.' },
  ];
  for (const a of articles) {
    c.db.prepare('INSERT OR IGNORE INTO help_articles (id, slug, title, category, body, published, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,1,?,?,?)')
      .run(a.id, a.slug, a.title, a.category, a.body, a.sort, ts, ts);
  }
  c.db.prepare('INSERT OR IGNORE INTO announcements (id, title, body, tone, audience, active, created_at) VALUES (?,?,?,?,?,1,?)')
    .run('ann_welcome_launch', 'New in Solucien', 'Two-factor sign-in, POPIA data export, template upgrade PRs, South African payment adapters (PayFast, Ozow, Yoco), and Afrikaans & French support are now available.', 'info', 'customers', ts);
}

const CHECKS_OK = { ci: 'passed', security: 'passed', dependencies: 'passed', docs: 'passed', license: 'passed' };
const caps = (o: Partial<Record<string, boolean>> = {}) => ({ branding: true, content: true, modules: false, visualEditor: false, repository: true, ...o });
const cfgName = { key: 'businessName', label: 'Business name', type: 'text', required: true, placeholder: 'Acme Ltd' } as const;
const cfgColor = { key: 'primaryColor', label: 'Brand colour', type: 'color', required: false, placeholder: '#1F4FD8', help: 'Used for buttons and accents.' } as const;
const cfgEmail = { key: 'contactEmail', label: 'Contact email', type: 'text', required: false, placeholder: 'hello@yourbusiness.com' } as const;

interface Seed { name: string; repo: string; status: 'published' | 'in_review' | 'draft' | 'deprecated'; featured?: boolean; v?: string; [k: string]: any }

const TEMPLATES: Seed[] = [
  { name: 'Corporate Website', repo: 'corporate-website', status: 'published', featured: true, category: 'Websites', productType: 'website', thumbnailStyle: 'website', accent: '#1F4FD8', industry: 'Professional services', complexity: 'starter',
    summary: 'A fast, accessible multi-page company website with contact forms and SEO built in.', platforms: ['Web'], technologies: ['React', 'Vite', 'TypeScript'], tags: ['marketing', 'landing', 'company', 'seo'],
    description: 'A polished marketing website for service businesses. Includes a responsive layout system, reusable content sections, structured SEO metadata, an accessible navigation pattern and a contact form wired to your own endpoint. Ships with Lighthouse-friendly defaults and a documented content model so non-developers can update copy safely.',
    features: ['Multi-page layout', 'Contact form', 'SEO metadata', 'Blog-ready content model', 'Accessible components'], screens: ['Home', 'About', 'Services', 'Pricing', 'Contact', 'Blog'], requirements: ['Node.js 20+', 'Any static host'],
    integrations: [{ name: 'Email form handler', requiresCredentials: true, note: 'Bring your own endpoint' }], limitations: 'No built-in CMS; content lives in the repository.', configFields: [cfgName, cfgColor, cfgEmail],
    requiredEnv: [{ name: 'CONTACT_ENDPOINT', description: 'URL that receives contact form submissions', secret: false }], capabilities: caps() },
  { name: 'Storefront Commerce', repo: 'storefront-commerce', status: 'published', featured: true, category: 'E-commerce', productType: 'web_app', thumbnailStyle: 'ecommerce', accent: '#0F766E', industry: 'Retail', complexity: 'advanced', access: 'paid', priceCents: 14900, currency: 'USD',
    summary: 'A complete online store with catalogue, cart, checkout and order management.', platforms: ['Web'], technologies: ['React', 'Node.js', 'PostgreSQL', 'TypeScript'], tags: ['shop', 'store', 'ecommerce', 'payments'],
    description: 'A production-grade storefront foundation: product catalogue with variants, persistent cart, multi-step checkout, discount codes, inventory tracking and an order management console for staff. Payment providers are abstracted behind an adapter so you can connect Stripe, Paystack or another processor without touching the checkout flow.',
    features: ['Product catalogue & variants', 'Cart and checkout', 'Order management', 'Inventory tracking', 'Discount codes'], screens: ['Storefront', 'Product detail', 'Cart', 'Checkout', 'Order history', 'Staff console'], requirements: ['Node.js 20+', 'PostgreSQL 15+'],
    integrations: [{ name: 'Payment processor', requiresCredentials: true }, { name: 'Transactional email', requiresCredentials: true }], externalServices: ['PostgreSQL', 'Payment processor'], limitations: 'Single-currency catalogue per deployment.',
    configFields: [cfgName, cfgColor, { key: 'currency', label: 'Store currency', type: 'select', required: true, options: ['USD', 'ZAR', 'EUR', 'GBP'] }], requiredEnv: [{ name: 'DATABASE_URL', description: 'PostgreSQL connection string', secret: true }, { name: 'PAYMENT_SECRET_KEY', description: 'Processor secret key', secret: true }], capabilities: caps({ modules: true }) },
  { name: 'SaaS Starter', repo: 'saas-starter', status: 'published', featured: true, category: 'SaaS', productType: 'web_app', thumbnailStyle: 'web_app', accent: '#6D28D9', industry: 'Software', complexity: 'advanced',
    summary: 'Multi-tenant SaaS foundation with teams, roles, billing hooks and an admin console.', platforms: ['Web'], technologies: ['React', 'Node.js', 'TypeScript', 'PostgreSQL'], tags: ['saas', 'multi-tenant', 'teams', 'billing'],
    description: 'Everything a B2B product needs before its first feature: secure authentication, organisations and invitations, role-based access control, an audit trail, API keys and a billing integration point. Includes an operator console and a documented upgrade path.',
    features: ['Authentication & sessions', 'Teams and roles', 'Audit log', 'API keys', 'Billing integration points', 'Operator console'], screens: ['Sign in', 'Onboarding', 'Dashboard', 'Team settings', 'Billing', 'Admin console'], requirements: ['Node.js 20+', 'PostgreSQL 15+'],
    integrations: [{ name: 'Billing provider', requiresCredentials: true }], externalServices: ['PostgreSQL'], limitations: 'Billing provider adapter is provided as an interface.', configFields: [cfgName, cfgColor], requiredEnv: [{ name: 'DATABASE_URL', description: 'PostgreSQL connection string', secret: true }], capabilities: caps({ modules: true }) },
  { name: 'School Management System', repo: 'school-suite', status: 'published', category: 'Education', productType: 'system', thumbnailStyle: 'system', accent: '#B45309', industry: 'Education', complexity: 'advanced',
    summary: 'Student records, timetables, attendance and report cards for schools and colleges.', platforms: ['Web'], technologies: ['React', 'Node.js', 'PostgreSQL'], tags: ['school', 'students', 'attendance', 'education'],
    description: 'A modular school administration system covering student and guardian records, class and subject management, timetable generation, daily attendance, assessments and printable report cards. Role-specific portals for administrators, teachers and parents.',
    features: ['Student records', 'Timetabling', 'Attendance', 'Report cards', 'Parent portal'], screens: ['Admin dashboard', 'Students', 'Classes', 'Timetable', 'Attendance', 'Reports'], requirements: ['Node.js 20+', 'PostgreSQL 15+'],
    integrations: [{ name: 'SMS gateway', requiresCredentials: true, note: 'Optional, for guardian alerts' }], externalServices: ['PostgreSQL'], limitations: 'Single-school deployments; multi-campus is on the roadmap.', configFields: [{ ...cfgName, label: 'School name' }, cfgColor], requiredEnv: [{ name: 'DATABASE_URL', description: 'PostgreSQL connection string', secret: true }], capabilities: caps({ modules: true }) },
  { name: 'Booking & Scheduling', repo: 'booking-engine', status: 'published', category: 'Booking & scheduling', productType: 'web_app', thumbnailStyle: 'dashboard', accent: '#BE185D', industry: 'Services', complexity: 'standard',
    summary: 'Appointment booking with availability rules, reminders and staff calendars.', platforms: ['Web'], technologies: ['React', 'Node.js', 'TypeScript'], tags: ['appointments', 'calendar', 'bookings', 'salon', 'clinic'],
    description: 'A flexible booking engine for salons, clinics, studios and consultants. Configure services, staff schedules and buffer times; customers self-book from a branded page; reminders reduce no-shows. Time-zone aware throughout.',
    features: ['Availability rules', 'Staff calendars', 'Email reminders', 'Online payments hook', 'Time-zone support'], screens: ['Booking page', 'Staff calendar', 'Services', 'Customers', 'Settings'], requirements: ['Node.js 20+'],
    integrations: [{ name: 'Calendar sync (iCal)', requiresCredentials: false }, { name: 'Email provider', requiresCredentials: true }], limitations: 'Two-way calendar sync is not included.', configFields: [cfgName, cfgColor, { key: 'timezone', label: 'Default time zone', type: 'text', required: true, placeholder: 'Africa/Johannesburg' }], requiredEnv: [], capabilities: caps() },
  { name: 'Analytics Dashboard Kit', repo: 'admin-dashboard-kit', status: 'published', category: 'Dashboards', productType: 'web_app', thumbnailStyle: 'dashboard', accent: '#0369A1', industry: 'Operations', complexity: 'standard',
    summary: 'Role-aware reporting dashboard with charts, filters and CSV export.', platforms: ['Web'], technologies: ['React', 'TypeScript', 'Vite'], tags: ['analytics', 'reporting', 'charts', 'kpi'],
    description: 'A clean operations dashboard foundation with a charting layer, reusable KPI cards, saved filters, role-based views and CSV export. Designed to sit on top of your existing data API.',
    features: ['KPI cards and charts', 'Saved filters', 'Role-based views', 'CSV export'], screens: ['Overview', 'Reports', 'Data table', 'Settings'], requirements: ['A REST data API'], integrations: [{ name: 'Your data API', requiresCredentials: true }], limitations: 'Bring your own data source.',
    configFields: [cfgName, cfgColor], requiredEnv: [{ name: 'DATA_API_URL', description: 'Base URL of your reporting API', secret: false }], capabilities: caps() },
  { name: 'Wallet Mobile App', repo: 'wallet-mobile-app', status: 'published', category: 'Mobile applications', productType: 'mobile_app', thumbnailStyle: 'mobile_app', accent: '#047857', industry: 'Financial services', complexity: 'advanced', access: 'contact',
    summary: 'Cross-platform mobile wallet with KYC onboarding, transfers and biometric sign-in.', platforms: ['iOS', 'Android'], technologies: ['React Native', 'TypeScript'], tags: ['fintech', 'wallet', 'mobile', 'kyc'],
    description: 'A regulated-industry ready mobile wallet foundation: guided KYC onboarding, a double-entry wallet ledger client, peer-to-peer transfers, biometric authentication and transaction history. Provided with an implementation engagement from our solutions team.',
    features: ['KYC onboarding', 'Wallet ledger', 'P2P transfers', 'Biometric login'], screens: ['Onboarding', 'Wallet home', 'Send money', 'Transactions', 'Profile'], requirements: ['Apple & Google developer accounts', 'KYC provider'],
    integrations: [{ name: 'KYC provider', requiresCredentials: true }, { name: 'Core banking / ledger API', requiresCredentials: true }], limitations: 'Requires a licensed financial partner.', configFields: [cfgName, cfgColor], requiredEnv: [], capabilities: caps() },
  { name: 'API Gateway Starter', repo: 'api-gateway-starter', status: 'published', category: 'Business systems', productType: 'api', thumbnailStyle: 'api', accent: '#334155', industry: 'Software', complexity: 'standard',
    summary: 'A lightweight API gateway with keys, rate limits and generated documentation.', platforms: ['Server'], technologies: ['Node.js', 'TypeScript', 'OpenAPI'], tags: ['api', 'gateway', 'rate limit', 'webhooks'],
    description: 'Put a consistent front door on your services: API key issuance and rotation, per-key rate limits, request logging, webhooks with signed payloads and auto-generated OpenAPI documentation.',
    features: ['API key management', 'Rate limiting', 'Signed webhooks', 'OpenAPI docs'], screens: ['Key management console', 'Usage', 'Docs'], requirements: ['Node.js 20+'], integrations: [], limitations: 'Single-region deployment.', configFields: [cfgName], requiredEnv: [], capabilities: caps() },
  { name: 'Restaurant Ordering App', repo: 'restaurant-ordering', status: 'in_review', category: 'Web applications', productType: 'web_app', thumbnailStyle: 'ecommerce', accent: '#C2410C', industry: 'Hospitality', complexity: 'standard',
    summary: 'Table and takeaway ordering with a kitchen display and menu management.', platforms: ['Web'], technologies: ['React', 'Node.js'], tags: ['restaurant', 'orders', 'menu'],
    description: 'QR-code table ordering and takeaway flows with a live kitchen display and a menu editor for managers. Supports modifiers, allergens and service charges.',
    features: ['QR table ordering', 'Kitchen display', 'Menu manager'], screens: ['Menu', 'Cart', 'Kitchen display', 'Manager console'], requirements: ['Node.js 20+'], integrations: [], limitations: 'No printer integration yet.', configFields: [cfgName], requiredEnv: [], capabilities: caps(), docsUrl: 'https://docs.solucien.example/restaurant-ordering' },
  { name: 'Real Estate Listings', repo: 'real-estate-listings', status: 'draft', category: 'Websites', productType: 'website', thumbnailStyle: 'website', accent: '#7C3AED', industry: 'Property', complexity: 'standard',
    summary: 'Property listing portal with search and enquiry management.', platforms: ['Web'], technologies: ['React'], tags: ['property', 'listings'], description: 'Work in progress.', features: [], screens: [], requirements: [], integrations: [], limitations: '', configFields: [], requiredEnv: [], capabilities: caps(), noVersion: true },
  { name: 'Legacy Portfolio Site', repo: 'portfolio-site', status: 'deprecated', category: 'Websites', productType: 'website', thumbnailStyle: 'website', accent: '#475569', industry: 'Creative', complexity: 'starter',
    summary: 'A simple portfolio site — superseded by the Corporate Website template.', platforms: ['Web'], technologies: ['React'], tags: ['portfolio'], description: 'Superseded. Use the Corporate Website template for new projects. This template no longer receives updates.', features: ['Gallery'], screens: ['Home'], requirements: [], integrations: [], limitations: '', configFields: [cfgName], requiredEnv: [], capabilities: caps(), docsUrl: 'https://docs.solucien.example/portfolio' },
];

async function seedDemo(c: AppContext) {
  const { t } = c; const pw = await hashPassword(DEMO_PASSWORD);
  const users: Array<[string, string, string]> = [['admin@solucien.test', 'Alex Morgan', 'super_admin'], ['editor@solucien.test', 'Priya Nair', 'catalogue_editor'], ['reviewer@solucien.test', 'Jordan Lee', 'reviewer'],
    ['publisher@solucien.test', 'Sam Okafor', 'publisher'], ['support@solucien.test', 'Taylor Reyes', 'support'], ['customer@solucien.test', 'Casey Brooks', 'user']];
  const ids: Record<string, string> = {};
  for (const [email, name, role] of users) { const id = newId('usr'); ids[role] = id; t.users.insert({ id, email, name, passwordHash: pw, role, status: 'active', emailVerifiedAt: now(), failedLogins: 0, createdAt: now(), updatedAt: now() }); }

  const repos = new Map<string, string>();
  for (const s of TEMPLATES) if (!repos.has(s.repo)) { const id = newId('src'); repos.set(s.repo, id); t.sources.insert({ id, org: 'demo-templates', repo: s.repo, description: `Source for ${s.name}`, active: true, createdBy: ids.super_admin, createdAt: now() }); }

  let age = 40;
  for (const s of TEMPLATES) {
    const { name, repo, status, featured, noVersion, v: _v, ...rest } = s; const id = newId('tpl'); const published = new Date(Date.now() - age-- * 86400_000).toISOString();
    const slug = name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    t.templates.insert({ id, slug, name, access: 'free', priceCents: 0, currency: 'USD', visibility: 'public', docsUrl: rest.docsUrl ?? `https://docs.solucien.example/${repo}`, demoUrl: null, thumbnailAssetId: null, screenshotAssetIds: [], externalServices: [], reviewNotes: '', ...rest,
      status, featured: !!featured, ownerId: ids.catalogue_editor, sourceId: repos.get(repo), createdAt: published, updatedAt: published, publishedAt: status === 'published' || status === 'deprecated' ? published : null });
    if (noVersion) continue;
    const vid = newId('ver'); const vstatus = status === 'published' ? 'published' : status === 'deprecated' ? 'deprecated' : 'in_review';
    t.versions.insert({ id: vid, templateId: id, version: '1.1.0', refType: 'tag', ref: 'v1.1.0', commitSha: sha(`demo-templates/${repo}@v1.1.0`), sourceOrg: 'demo-templates', sourceRepo: repo, releaseNotes: 'Dependency updates, accessibility fixes and improved documentation.',
      compatibility: 'Node.js 20+', breakingChanges: '', checks: status === 'in_review' ? { ...CHECKS_OK, security: 'pending' } : CHECKS_OK, status: vstatus, createdBy: ids.catalogue_editor, approvedBy: vstatus === 'in_review' ? null : ids.reviewer, createdAt: published, approvedAt: vstatus === 'in_review' ? null : published, publishedAt: vstatus === 'published' ? published : null });
    if (status !== 'in_review') t.templates.update(id, { currentVersionId: vid });
    t.audit.insert({ id: newId('aud'), actorId: ids.catalogue_editor, actorEmail: 'editor@solucien.test', action: 'template.created', entityType: 'template', entityId: id, after: { name }, createdAt: published });
    if (status === 'published') t.audit.insert({ id: newId('aud'), actorId: ids.publisher, actorEmail: 'publisher@solucien.test', action: 'template.publish', entityType: 'template', entityId: id, after: { status: 'published' }, createdAt: published });
  }

  // Demo promotions and a gift voucher
  t.promotions.insert({ id: newId('prm'), code: 'WELCOME10', label: '10% off your first order', type: 'percent', value: 10, currency: null, minSpendMinor: 0, maxDiscountMinor: 5000, perUserLimit: 1, stackable: false, active: true, newCustomersOnly: true, createdBy: ids.super_admin, createdAt: now() });
  t.promotions.insert({ id: newId('prm'), code: 'SAVE25', label: '$25 off orders over $100', type: 'fixed', value: 2500, currency: 'USD', minSpendMinor: 10000, stackable: false, active: true, newCustomersOnly: false, createdBy: ids.super_admin, createdAt: now() });
  const vid = newId('vch'); t.vouchers.insert({ id: vid, code: 'GIFT-DEMO-50', kind: 'gift', currency: 'USD', initialMinor: 5000, balanceMinor: 5000, status: 'active', createdBy: ids.super_admin, createdAt: now() });
  t.voucherLedger.insert({ id: newId('vle'), voucherId: vid, deltaMinor: 5000, kind: 'issue', note: 'Demo voucher', createdAt: now() });

  // One finished demo project for the customer
  const corp = t.templates.find({ slug: 'corporate-website' }); const ver = t.versions.get(corp.currentVersionId); const pid = newId('prj');
  t.projects.insert({ id: pid, ownerId: ids.user, name: 'Brooks Consulting', templateId: corp.id, templateVersionId: ver.id, versionLabel: ver.version, commitSha: ver.commitSha, status: 'ready', repoName: 'brooks-consulting-demo', repoUrl: 'https://github.com/solucien-customer-projects/brooks-consulting-demo', repoFullName: 'solucien-customer-projects/brooks-consulting-demo', mode: 'sandbox',
    config: { businessName: 'Brooks Consulting', primaryColor: '#1F4FD8' }, idempotencyKey: 'seed-demo-project', createdAt: now(), updatedAt: now(), lastActivityAt: now() });
  const stages = ['validate', 'repository', 'template', 'configuration', 'finalize'].map((k, i) => ({ key: k, label: ['Validating request', 'Creating repository', 'Copying pinned template', 'Applying configuration', 'Finalising project'][i], status: 'done' }));
  t.jobs.insert({ id: `job_${pid.slice(4)}`, projectId: pid, status: 'succeeded', stage: 'finalize', stages, attempts: 1, cancelRequested: false, createdAt: now(), updatedAt: now(), startedAt: now(), finishedAt: now() });
}

interface OrgRepoSeed {
  name: string;
  repo: string;
  commitSha: string;
  defaultBranch: string;
  featured?: boolean;
  category: string;
  productType: 'website' | 'web_app' | 'mobile_app' | 'system' | 'api' | 'other';
  thumbnailStyle: 'website' | 'web_app' | 'mobile_app' | 'system' | 'api' | 'dashboard' | 'ecommerce';
  accent: string;
  industry: string;
  complexity: 'starter' | 'standard' | 'advanced';
  summary: string;
  description: string;
  platforms: string[];
  technologies: string[];
  tags: string[];
  features: string[];
  screens: string[];
  requirements: string[];
  limitations: string;
  demoUrl?: string | null;
  releaseNotes: string;
  compatibility: string;
  pushedAt: string;
}

const ORG_REPOS: OrgRepoSeed[] = [
  {
    name: 'Solucien Platform',
    repo: 'solucien-platform',
    commitSha: '6a0a1e2c8cbdd1e2bcddcc8b242a6934cf6d2de8',
    defaultBranch: 'main',
    featured: true,
    category: 'SaaS',
    productType: 'system',
    thumbnailStyle: 'web_app',
    accent: '#991B1B',
    industry: 'Software',
    complexity: 'advanced',
    summary: 'Full-stack TypeScript monorepo with Template Marketplace, Admin Panel, and Fastify REST API.',
    description: 'The flagship Solucien Industries web platform: a React + Vite customer marketplace, a role-based Admin Panel, and a hardened Fastify + SQLite API with OpenAPI docs, server-side payments, promotions, audit logging, and idempotent GitHub provisioning. Optional modules can be toggled at runtime without code changes.',
    platforms: ['Web', 'Server'],
    technologies: ['TypeScript', 'React', 'Vite', 'Fastify', 'SQLite'],
    tags: ['solucien', 'monorepo', 'marketplace', 'admin', 'fastify', 'rbac'],
    features: ['Template marketplace', 'Role-based admin panel', 'Hardened Fastify API', 'Signed payment webhooks', 'Idempotent provisioning'],
    screens: ['Marketplace', 'Template detail', 'My projects', 'Billing', 'Admin dashboard', 'Templates editor', 'Audit log'],
    requirements: ['Node.js 22+', 'Git'],
    limitations: 'Single-node SQLite database by default; PostgreSQL recommended for horizontal scaling.',
    releaseNotes: 'Pinned to main with backend security hardening, 20 additive DB indexes, gzip compression, /metrics, and enriched OpenAPI schemas.',
    compatibility: 'Node.js 22+',
    pushedAt: '2026-12-31T12:34:49Z',
  },
  {
    name: "God's Eye View",
    repo: 'gods-eye-view',
    commitSha: '591f299d11f38a612629a274463196d57ae3862e',
    defaultBranch: 'main',
    featured: true,
    category: 'Dashboards',
    productType: 'web_app',
    thumbnailStyle: 'dashboard',
    accent: '#0F766E',
    industry: 'Geospatial',
    complexity: 'advanced',
    summary: 'Live open-source spatial intelligence viewer rendered on a photorealistic 3D globe in the browser.',
    description: 'A browser-based spatial intelligence application combining open-source real-time feeds on a photorealistic 3D globe. Maintained in the Solucien-Industries GitHub organisation as a fork of upstream bilawalsidhu/gods-eye-view.',
    platforms: ['Web'],
    technologies: ['JavaScript', '3D Globe', 'Geospatial'],
    tags: ['geospatial', 'globe', 'maps', 'spatial', 'monitoring'],
    features: ['Photorealistic 3D globe', 'Live open-source feeds', 'Browser-native viewing'],
    screens: ['Globe viewer', 'Layer controls', 'Feed inspector'],
    requirements: ['Modern WebGL-capable browser'],
    limitations: 'Upstream fork of bilawalsidhu/gods-eye-view; review the repository license before commercial redistribution.',
    demoUrl: 'https://maptheworld.ai/',
    releaseNotes: 'Pinned to the latest commit on Solucien-Industries/gods-eye-view (main).',
    compatibility: 'Modern browsers (WebGL)',
    pushedAt: '2026-10-10T03:59:46Z',
  },
  {
    name: 'Security Audit Skill',
    repo: 'security-audit-skill',
    commitSha: 'c1c8a8c1471069fb0e188eeaff69b8e8db6564a8',
    defaultBranch: 'main',
    category: 'Business systems',
    productType: 'other',
    thumbnailStyle: 'api',
    accent: '#1E293B',
    industry: 'Security',
    complexity: 'standard',
    summary: 'Multi-phase security audit workflow producing independently verified, machine-readable findings.',
    description: 'A structured workflow for running multi-phase security audits with independently verified, machine-readable findings. Maintained in the Solucien-Industries GitHub organisation as an MIT-licensed fork of upstream cloudflare/security-audit-skill.',
    platforms: ['CLI', 'Server'],
    technologies: ['JavaScript', 'Security', 'JSON'],
    tags: ['security', 'audit', 'verification', 'compliance'],
    features: ['Multi-phase audit workflow', 'Independent finding verification', 'Machine-readable output'],
    screens: ['Audit report output'],
    requirements: ['Node.js 20+'],
    limitations: 'Upstream fork of cloudflare/security-audit-skill (MIT License).',
    releaseNotes: 'Pinned to the latest commit on Solucien-Industries/security-audit-skill (main).',
    compatibility: 'Cross-platform CLI',
    pushedAt: '2026-09-14T19:29:02Z',
  },
  {
    name: 'Quick Push',
    repo: 'quick-push',
    commitSha: '763fe5651a1250c1dfd251bba0d1d781615b03ed',
    defaultBranch: 'main',
    category: 'Mobile applications',
    productType: 'mobile_app',
    thumbnailStyle: 'mobile_app',
    accent: '#2563EB',
    industry: 'Developer tools',
    complexity: 'starter',
    summary: 'Lightweight macOS menu bar utility for quickly testing Expo push notifications.',
    description: 'A compact native macOS menu bar utility built with Swift for sending and testing Expo push notifications during mobile development. Maintained in the Solucien-Industries GitHub organisation as an MIT-licensed fork of upstream Code-with-Beto/quick-push.',
    platforms: ['macOS'],
    technologies: ['Swift', 'Expo', 'Push Notifications'],
    tags: ['expo', 'push', 'macos', 'swift', 'notifications'],
    features: ['Menu bar quick access', 'Expo push payload testing', 'Native macOS experience'],
    screens: ['Menu bar popover', 'Notification composer'],
    requirements: ['macOS', 'Xcode (to build from source)'],
    limitations: 'macOS only. Upstream fork of Code-with-Beto/quick-push (MIT License).',
    demoUrl: 'https://apps.apple.com/us/app/quickpush-tool/id6758917536',
    releaseNotes: 'Pinned to the latest commit on Solucien-Industries/quick-push (main).',
    compatibility: 'macOS',
    pushedAt: '2026-02-20T17:31:46Z',
  },
  {
    name: 'Ghidra',
    repo: 'ghidra',
    commitSha: '01a4e54c75ffd82602d5050c7b2aa1fd3c7db5cf',
    defaultBranch: 'master',
    category: 'Business systems',
    productType: 'system',
    thumbnailStyle: 'system',
    accent: '#B91C1C',
    industry: 'Security',
    complexity: 'advanced',
    summary: 'Software reverse engineering (SRE) framework for binary analysis, disassembly, and decompilation.',
    description: 'A comprehensive software reverse engineering suite covering disassembly, assembly, decompilation, graphing, and scripting across multiple architectures. Maintained in the Solucien-Industries GitHub organisation as an Apache-2.0 fork of upstream NationalSecurityAgency/ghidra.',
    platforms: ['Desktop', 'Linux', 'macOS', 'Windows'],
    technologies: ['Java', 'Reverse Engineering', 'Decompiler'],
    tags: ['ghidra', 'security', 'reverse-engineering', 'binary', 'analysis'],
    features: ['Disassembler & decompiler', 'Multi-architecture support', 'Collaborative analysis', 'Extensible scripting'],
    screens: ['Project manager', 'Code browser', 'Decompiler view'],
    requirements: ['JDK 17+'],
    limitations: 'Upstream fork of NationalSecurityAgency/ghidra (Apache-2.0 License). Large repository.',
    demoUrl: 'https://www.nsa.gov/ghidra',
    releaseNotes: 'Pinned to the latest commit on Solucien-Industries/ghidra (master).',
    compatibility: 'Windows, macOS, Linux (JDK 17+)',
    pushedAt: '2026-06-10T13:59:46Z',
  },
  {
    name: 'Erlang/OTP',
    repo: 'otp',
    commitSha: 'f58ce1fc2b8fd9bf22801463fe657ada3cd1c81a',
    defaultBranch: 'master',
    category: 'Business systems',
    productType: 'api',
    thumbnailStyle: 'api',
    accent: '#7C2D12',
    industry: 'Infrastructure',
    complexity: 'advanced',
    summary: 'Erlang/OTP runtime and standard libraries for concurrent, fault-tolerant distributed systems.',
    description: 'The Erlang/OTP platform and standard library ecosystem for building scalable, fault-tolerant, soft real-time systems. Maintained in the Solucien-Industries GitHub organisation as an Apache-2.0 fork of upstream erlang/otp.',
    platforms: ['Server', 'Linux'],
    technologies: ['Erlang', 'OTP', 'Distributed Systems'],
    tags: ['erlang', 'otp', 'distributed', 'concurrency', 'runtime'],
    features: ['Actor-model concurrency', 'Supervision trees', 'Hot code loading', 'Standard OTP libraries'],
    screens: ['Runtime & shell'],
    requirements: ['Build toolchain (C compiler, make, autoconf)'],
    limitations: 'Upstream fork of erlang/otp (Apache-2.0 License). Large repository.',
    demoUrl: 'http://erlang.org',
    releaseNotes: 'Pinned to the latest commit on Solucien-Industries/otp (master).',
    compatibility: 'Linux, macOS, Windows',
    pushedAt: '2020-06-08T11:55:51Z',
  },
];

export function seedOrgRepos(c: AppContext) {
  const { t } = c;
  const adminId = t.users.find({ role: 'super_admin' })?.id ?? null;
  const editorId = t.users.find({ role: 'catalogue_editor' })?.id ?? adminId;
  const reviewerId = t.users.find({ role: 'reviewer' })?.id ?? adminId;
  const publisherId = t.users.find({ role: 'publisher' })?.id ?? adminId;
  const publisherEmail = t.users.find({ role: 'publisher' })?.email ?? 'admin@solucien.test';
  const editorEmail = t.users.find({ role: 'catalogue_editor' })?.email ?? 'editor@solucien.test';

  for (const r of ORG_REPOS) {
    const existingSrc = t.sources.find({ org: 'Solucien-Industries', repo: r.repo });
    const sourceId = existingSrc?.id ?? newId('src');
    if (!existingSrc) {
      t.sources.insert({
        id: sourceId,
        org: 'Solucien-Industries',
        repo: r.repo,
        description: r.summary,
        active: true,
        createdBy: adminId,
        createdAt: r.pushedAt,
      });
    }
    const slug = r.repo;
    if (t.templates.find({ slug })) continue;
    const id = newId('tpl');
    t.templates.insert({
      id,
      slug,
      name: r.name,
      summary: r.summary,
      description: r.description,
      category: r.category,
      productType: r.productType,
      industry: r.industry,
      tags: r.tags,
      platforms: r.platforms,
      technologies: r.technologies,
      features: r.features,
      requirements: r.requirements,
      screens: r.screens,
      integrations: [],
      limitations: r.limitations,
      docsUrl: `https://github.com/Solucien-Industries/${r.repo}`,
      demoUrl: r.demoUrl ?? null,
      thumbnailAssetId: null,
      thumbnailStyle: r.thumbnailStyle,
      accent: r.accent,
      screenshotAssetIds: [],
      capabilities: caps(),
      configFields: [cfgName, cfgColor],
      requiredEnv: [],
      externalServices: [],
      access: 'free',
      priceCents: 0,
      currency: 'USD',
      complexity: r.complexity,
      status: 'published',
      visibility: 'public',
      featured: !!r.featured,
      ownerId: editorId,
      sourceId,
      reviewNotes: '',
      createdAt: r.pushedAt,
      updatedAt: r.pushedAt,
      publishedAt: r.pushedAt,
    });
    const vid = newId('ver');
    t.versions.insert({
      id: vid,
      templateId: id,
      version: '1.0.0',
      refType: 'commit',
      ref: r.commitSha,
      commitSha: r.commitSha,
      sourceOrg: 'Solucien-Industries',
      sourceRepo: r.repo,
      releaseNotes: r.releaseNotes,
      compatibility: r.compatibility,
      breakingChanges: '',
      checks: CHECKS_OK,
      status: 'published',
      createdBy: editorId,
      approvedBy: reviewerId,
      createdAt: r.pushedAt,
      approvedAt: r.pushedAt,
      publishedAt: r.pushedAt,
    });
    t.templates.update(id, { currentVersionId: vid });
    t.audit.insert({ id: newId('aud'), actorId: editorId, actorEmail: editorEmail, action: 'template.created', entityType: 'template', entityId: id, after: { name: r.name, source: `Solucien-Industries/${r.repo}` }, createdAt: r.pushedAt });
    t.audit.insert({ id: newId('aud'), actorId: publisherId, actorEmail: publisherEmail, action: 'template.publish', entityType: 'template', entityId: id, after: { status: 'published', commitSha: r.commitSha }, createdAt: r.pushedAt });
  }
}

export function seedTemplatePreviews(c: AppContext) {
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../assets/previews');
  if (!existsSync(dir)) return;
  const adminId = c.t.users.find({ role: 'super_admin' })?.id ?? null;
  const ts = now();
  const files = readdirSync(dir).filter((f) => f.endsWith('.jpg') || f.endsWith('.png') || f.endsWith('.webp'));
  const findTpl = c.db.prepare('SELECT id, thumbnail_asset_id FROM templates WHERE slug = ?');
  const insertAsset = c.db.prepare('INSERT OR IGNORE INTO assets (id, filename, mime, size, sha256, data, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const setThumb = c.db.prepare('UPDATE templates SET thumbnail_asset_id = ?, updated_at = ? WHERE id = ? AND thumbnail_asset_id IS NULL');
  for (const file of files) {
    const ext = file.slice(file.lastIndexOf('.'));
    const slug = file.slice(0, -ext.length);
    const tpl = findTpl.get(slug) as { id: string; thumbnail_asset_id: string | null } | undefined;
    if (!tpl || tpl.thumbnail_asset_id) continue;
    const data = readFileSync(join(dir, file));
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const sha256 = createHash('sha256').update(data).digest('hex');
    const assetId = `ast_prev_${slug}`;
    insertAsset.run(assetId, file, mime, data.length, sha256, data, adminId, ts);
    setThumb.run(assetId, ts, tpl.id);
  }
}
