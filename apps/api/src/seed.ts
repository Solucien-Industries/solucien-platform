import { createHash } from 'node:crypto';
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
