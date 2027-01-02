import { z } from 'zod';
import { hasPermission } from '@solucien/permissions';
import { now, fromRows } from '@solucien/database';
import { newId, slugify } from '@solucien/utils';
import type { AdminTemplate, TemplateCard, TemplateDetail, TemplateAction, TemplateOverview, TemplateStatus, VersionChecks, TemplateVersion, Facets } from '@solucien/types';
import { ProvisionError } from '../services/provisioner';
import { Routes, HttpError, badRequest, conflict, forbidden, notFound, paged, created, pageQuery, offset } from '../http';
import type { AppContext } from '../context';
import { ACTION_PERMISSION, computeReadiness, defaultTargetStatus, planTransition } from './lifecycle';
import { scoreTemplateMatch } from '../services/search';

const str = (max: number) => z.string().trim().max(max);
const list = (n: number, m = 60) => z.array(str(m).min(1)).max(n);
/** Only http(s) links are accepted: `javascript:` and other schemes would become stored XSS in the catalogue. */
const httpUrl = z.string().trim().max(300).refine((v) => { try { return ['http:', 'https:'].includes(new URL(v).protocol); } catch { return false; } }, 'Must be a valid http(s) URL');
const url = z.union([z.literal(''), httpUrl]).nullable();

export const templateFields = z.object({
  name: str(80).min(2), summary: str(240), description: str(8000), category: str(60), productType: z.enum(['website', 'web_app', 'mobile_app', 'system', 'api', 'other']),
  industry: str(60), tags: list(20, 30), platforms: list(10), technologies: list(25), features: list(30, 120), requirements: list(20, 160), screens: list(40, 80),
  integrations: z.array(z.object({ name: str(60).min(1), requiresCredentials: z.boolean(), note: str(160).optional() })).max(20), limitations: str(1500),
  docsUrl: url, demoUrl: url, thumbnailAssetId: z.string().nullable(), thumbnailStyle: z.enum(['website', 'web_app', 'mobile_app', 'system', 'api', 'dashboard', 'ecommerce']),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/), screenshotAssetIds: z.array(z.string()).max(8),
  capabilities: z.object({ branding: z.boolean(), content: z.boolean(), modules: z.boolean(), visualEditor: z.boolean(), repository: z.boolean() }),
  configFields: z.array(z.object({ key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,40}$/), label: str(60).min(1), type: z.enum(['text', 'select', 'boolean', 'color', 'url']), required: z.boolean(), placeholder: str(100).optional(), options: z.array(str(60)).max(20).optional(), help: str(200).optional() })).max(20),
  requiredEnv: z.array(z.object({ name: z.string().regex(/^[A-Z][A-Z0-9_]*$/), description: str(200), secret: z.boolean() })).max(30),
  externalServices: list(15, 60), access: z.enum(['free', 'paid', 'contact']), priceCents: z.number().int().min(0).max(100_000_000), currency: z.string().length(3),
  complexity: z.enum(['starter', 'standard', 'advanced']), featured: z.boolean(),
});
const createBody = templateFields.partial().extend({ name: str(80).min(2) });
const updateBody = templateFields.partial();

const DEFAULT_CAPS = { branding: true, content: true, modules: false, visualEditor: false, repository: true };

function toCard(t: any, v: any | null): TemplateCard {
  return {
    id: t.id, slug: t.slug, name: t.name, summary: t.summary, category: t.category, productType: t.productType, industry: t.industry, tags: t.tags, platforms: t.platforms,
    technologies: t.technologies, features: t.features, thumbnailAssetId: t.thumbnailAssetId, thumbnailStyle: t.thumbnailStyle, accent: t.accent, access: t.access,
    priceCents: t.priceCents, currency: t.currency, complexity: t.complexity, version: v?.version ?? null, publishedAt: t.publishedAt, featured: !!t.featured,
    sourceOrg: v?.sourceOrg ?? null, sourceRepo: v?.sourceRepo ?? null, docsUrl: t.docsUrl || null,
    ratingAverage: t._ratingAvg != null ? Math.round(Number(t._ratingAvg) * 10) / 10 : null,
    ratingCount: t._ratingCount != null ? Number(t._ratingCount) : 0,
  };
}
function toDetail(t: any, v: any | null): TemplateDetail {
  return {
    ...toCard(t, v), description: t.description, requirements: t.requirements, screens: t.screens, integrations: t.integrations, limitations: t.limitations, docsUrl: t.docsUrl || null,
    demoUrl: t.demoUrl || null, screenshotAssetIds: t.screenshotAssetIds, capabilities: t.capabilities, configFields: t.configFields, requiredEnv: t.requiredEnv, externalServices: t.externalServices,
    versionInfo: v ? { version: v.version, releasedAt: v.publishedAt, notes: v.releaseNotes, compatibility: v.compatibility, breakingChanges: v.breakingChanges } : null,
  };
}
const toVersion = (v: any): TemplateVersion => v;

export function publishedTemplates(c: AppContext) {
  const rows = c.db.prepare(`SELECT t.*, v.id AS _v_id, v.template_id AS _v_template_id, v.version AS _v_version, v.ref_type AS _v_ref_type, v.ref AS _v_ref,
    v.commit_sha AS _v_commit_sha, v.source_org AS _v_source_org, v.source_repo AS _v_source_repo, v.release_notes AS _v_release_notes,
    v.compatibility AS _v_compatibility, v.breaking_changes AS _v_breaking_changes, v.checks_json AS _v_checks_json, v.status AS _v_status,
    v.created_by AS _v_created_by, v.approved_by AS _v_approved_by, v.created_at AS _v_created_at, v.approved_at AS _v_approved_at, v.published_at AS _v_published_at,
    rv.avg_rating AS _rating_avg, rv.review_count AS _rating_count
    FROM templates t JOIN template_versions v ON v.id = t.current_version_id
    LEFT JOIN (SELECT template_id, AVG(rating) AS avg_rating, COUNT(*) AS review_count FROM template_public_reviews GROUP BY template_id) rv ON rv.template_id = t.id
    WHERE t.status = 'published' AND t.visibility = 'public' AND v.status = 'published'`).all() as Array<Record<string, unknown>>;
  return rows.map((row) => {
    const tRow: Record<string, unknown> = {};
    const vRow: Record<string, unknown> = {};
    let ratingAvg: unknown = null; let ratingCount = 0;
    for (const [k, val] of Object.entries(row)) {
      if (k === '_rating_avg') ratingAvg = val;
      else if (k === '_rating_count') ratingCount = Number(val ?? 0);
      else if (k.startsWith('_v_')) vRow[k.slice(3)] = val;
      else tRow[k] = val;
    }
    const tObj = fromRows([tRow])[0];
    tObj._ratingAvg = ratingAvg;
    tObj._ratingCount = ratingCount;
    return { t: tObj, v: fromRows([vRow])[0] };
  });
}

function count(values: string[]): Array<{ value: string; count: number }> {
  const m = new Map<string, number>(); for (const v of values) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

export function templateRoutes(c: AppContext): Routes {
  const r = new Routes();
  const T = c.t.templates;
  const mod = 'marketplace' as const;

  const resolve = (idOrSlug: string) => T.get(idOrSlug) ?? T.find({ slug: idOrSlug });
  const sourceApproved = (v: any | null) => !!v && !!c.t.sources.find({ org: v.sourceOrg, repo: v.sourceRepo })?.active;
  const versionsOf = (id: string): any[] => fromRows(c.db.prepare('SELECT * FROM template_versions WHERE template_id = ? ORDER BY created_at DESC, rowid DESC').all(id));
  const reviewTarget = (t: any, vs: any[]) => vs.find((v) => v.id === t.currentVersionId) ?? vs[0] ?? null;

  function adminDto(t: any): AdminTemplate {
    const vs = versionsOf(t.id);
    const target = vs.find((v) => ['in_review', 'approved'].includes(v.status)) ?? reviewTarget(t, vs);
    const cur = vs.find((v) => v.id === t.currentVersionId) ?? target;
    const reviews = fromRows(c.db.prepare('SELECT r.*, u.name AS reviewer_name FROM template_reviews r LEFT JOIN users u ON u.id = r.reviewer_id WHERE r.template_id = ? ORDER BY r.created_at DESC, r.rowid DESC').all(t.id)) as any[];
    return {
      ...toDetail(t, cur), status: t.status, ownerId: t.ownerId, ownerName: t.ownerId ? c.t.users.get(t.ownerId)?.name ?? null : null, sourceId: t.sourceId, currentVersionId: t.currentVersionId,
      reviewNotes: t.reviewNotes, createdAt: t.createdAt, updatedAt: t.updatedAt, visibility: t.visibility, versions: vs.map(toVersion),
      readiness: computeReadiness({ template: t, version: target, sourceApproved: sourceApproved(target) }), reviews,
    };
  }
  const touch = (id: string, patch: Record<string, unknown> = {}) => T.update(id, { ...patch, updatedAt: now() });

  // =============== Customer catalogue (published only) ===============
  const catalogueQuery = pageQuery.extend({
    q: z.string().trim().max(100).optional(), category: z.string().optional(), productType: z.string().optional(), industry: z.string().optional(),
    platform: z.string().optional(), technology: z.string().optional(), feature: z.string().optional(), access: z.string().optional(), sourceOrg: z.string().optional(),
    sort: z.enum(['relevance', 'newest', 'name']).default('relevance'),
  });

  r.add({ method: 'GET', path: '/templates', summary: 'Search the published template catalogue', tag: 'Catalogue', auth: 'public', module: mod, query: catalogueQuery, handler: ({ query: q }) => {
    const term = q.q?.toLowerCase();
    let rows = publishedTemplates(c).filter(({ t, v }) =>
      (!q.category || t.category === q.category) && (!q.productType || t.productType === q.productType) && (!q.industry || t.industry === q.industry) &&
      (!q.platform || t.platforms.includes(q.platform)) && (!q.technology || t.technologies.includes(q.technology)) && (!q.feature || t.features.includes(q.feature)) && (!q.access || t.access === q.access) &&
      (!q.sourceOrg || String(v?.sourceOrg ?? '').toLowerCase() === q.sourceOrg.toLowerCase()));
    const score = (t: any) => (term ? scoreTemplateMatch(t, term) : 0);
    if (term) rows = rows.filter(({ t }) => score(t) > 0);
    rows.sort((a, b) => {
      if (q.sort === 'name') return a.t.name.localeCompare(b.t.name);
      if (q.sort === 'relevance' && term) return score(b.t) - score(a.t);
      if (q.sort === 'relevance' && b.t.featured !== a.t.featured) return b.t.featured - a.t.featured;
      return String(b.t.publishedAt).localeCompare(String(a.t.publishedAt));
    });
    const total = rows.length;
    return paged(rows.slice(offset(q), offset(q) + q.pageSize).map(({ t, v }) => toCard(t, v)), q.page, q.pageSize, total);
  } });

  r.add({ method: 'GET', path: '/templates/facets', summary: 'Facet counts for catalogue filters', tag: 'Catalogue', auth: 'public', module: mod, handler: (): Facets => {
    const p = publishedTemplates(c).map((x) => x.t);
    return { categories: count(p.map((t: any) => t.category)), productTypes: count(p.map((t: any) => t.productType)), industries: count(p.map((t: any) => t.industry)),
      platforms: count(p.flatMap((t: any) => t.platforms)), technologies: count(p.flatMap((t: any) => t.technologies)), features: count(p.flatMap((t: any) => t.features)).slice(0, 20), access: count(p.map((t: any) => t.access)) };
  } });

  r.add({ method: 'GET', path: '/templates/home', summary: 'Marketplace landing data', tag: 'Catalogue', auth: 'public', module: mod, handler: () => {
    const rows = publishedTemplates(c);
    const byDate = [...rows].sort((a, b) => String(b.t.publishedAt).localeCompare(String(a.t.publishedAt)));
    const orgLower = c.env.TEMPLATE_SOURCE_ORG.toLowerCase();
    const repositories = byDate
      .filter(({ v }) => String(v?.sourceOrg ?? '').toLowerCase() === orgLower)
      .sort((a, b) => (a.t.slug === 'solucien-platform' ? -1 : b.t.slug === 'solucien-platform' ? 1 : String(b.t.publishedAt).localeCompare(String(a.t.publishedAt))))
      .map(({ t, v }) => toCard(t, v));
    return { featured: rows.filter(({ t }) => t.featured).slice(0, 6).map(({ t, v }) => toCard(t, v)), recent: byDate.slice(0, 8).map(({ t, v }) => toCard(t, v)), repositories, categories: count(rows.map((x) => x.t.category)) };
  } });

  r.add({ method: 'GET', path: '/templates/:slug', summary: 'Published template detail', tag: 'Catalogue', auth: 'optional', module: mod, params: z.object({ slug: z.string() }), handler: ({ params, user }) => {
    const hit = publishedTemplates(c).find((x) => x.t.slug === params.slug);
    if (!hit) throw notFound('Template');
    const d = toDetail(hit.t, hit.v);
    if (user && hit.t.access === 'paid') d.entitled = !!c.t.entitlements.find({ userId: user.id, templateId: hit.t.id });
    return d;
  } });

  // =============== Admin: overview & list ===============
  r.add({ method: 'GET', path: '/admin/templates/overview', summary: 'Template management overview', tag: 'Admin · Templates', auth: { permission: 'template.view' }, module: mod, handler: (): TemplateOverview => {
    const counts = Object.fromEntries((['draft', 'in_review', 'approved', 'published', 'deprecated', 'archived'] as TemplateStatus[]).map((s) => [s, 0])) as Record<TemplateStatus, number>;
    for (const row of c.db.prepare('SELECT status, COUNT(*) n FROM templates GROUP BY status').all() as Array<{ status: TemplateStatus; n: number }>) counts[row.status] = row.n;
    const j = (s: string) => (c.db.prepare('SELECT COUNT(*) n FROM provisioning_jobs WHERE status = ?').get(s) as { n: number }).n;
    const total = (c.db.prepare('SELECT COUNT(*) n FROM provisioning_jobs').get() as { n: number }).n;
    return { counts, total: Object.values(counts).reduce((a, b) => a + b, 0), awaitingReview: counts.in_review,
      recentChanges: c.audit.list({ entityType: 'template', limit: 8, offset: 0 }).items as any,
      provisioning: { total, succeeded: j('succeeded'), failed: j('failed'), active: j('queued') + j('running') } };
  } });

  r.add({ method: 'GET', path: '/admin/templates', summary: 'List templates with status filter', tag: 'Admin · Templates', auth: { permission: 'template.view' }, module: mod,
    query: pageQuery.extend({ status: z.string().optional(), q: z.string().trim().max(100).optional() }), handler: ({ query: q }) => {
      const where: string[] = []; const args: unknown[] = [];
      if (q.status) { where.push('t.status = ?'); args.push(q.status); }
      if (q.q) { where.push('(t.name LIKE ? OR t.category LIKE ? OR t.slug LIKE ?)'); args.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
      const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = (c.db.prepare(`SELECT COUNT(*) n FROM templates t ${w}`).get(...(args as any[])) as { n: number }).n;
      const rows = fromRows(c.db.prepare(`SELECT t.*, u.name AS owner_name, v.version AS version_label FROM templates t LEFT JOIN users u ON u.id = t.owner_id
        LEFT JOIN template_versions v ON v.id = t.current_version_id ${w} ORDER BY t.updated_at DESC LIMIT ? OFFSET ?`).all(...(args as any[]), q.pageSize, offset(q))) as any[];
      return paged(rows.map((t) => ({ id: t.id, slug: t.slug, name: t.name, category: t.category, productType: t.productType, status: t.status, version: t.versionLabel, updatedAt: t.updatedAt,
        ownerName: t.ownerName, thumbnailAssetId: t.thumbnailAssetId, thumbnailStyle: t.thumbnailStyle, accent: t.accent, featured: !!t.featured })), q.page, q.pageSize, total);
    } });

  // =============== Admin: CRUD ===============
  r.add({ method: 'POST', path: '/admin/templates', summary: 'Register a new template (draft)', tag: 'Admin · Templates', auth: { permission: 'template.create' }, module: mod, body: createBody, handler: ({ body, user, req }) => {
    if (body.featured !== undefined && !hasPermission(user, 'template.publish')) throw forbidden('Only publishers can feature templates');
    if (body.category && !c.settings.categories().includes(body.category)) throw badRequest(`Unknown category. Choose one of: ${c.settings.categories().join(', ')}`);
    let slug = slugify(body.name, 50); for (let i = 2; T.find({ slug }); i++) slug = `${slugify(body.name, 46)}-${i}`;
    const id = newId('tpl');
    T.insert({
      id, slug, name: body.name, summary: body.summary ?? '', description: body.description ?? '', category: body.category ?? '', productType: body.productType ?? 'web_app', industry: body.industry ?? '',
      tags: body.tags ?? [], platforms: body.platforms ?? [], technologies: body.technologies ?? [], features: body.features ?? [], requirements: body.requirements ?? [], screens: body.screens ?? [],
      integrations: body.integrations ?? [], limitations: body.limitations ?? '', docsUrl: body.docsUrl || null, demoUrl: body.demoUrl || null, thumbnailAssetId: body.thumbnailAssetId ?? null,
      thumbnailStyle: body.thumbnailStyle ?? 'web_app', accent: body.accent ?? c.settings.brand().primary, screenshotAssetIds: body.screenshotAssetIds ?? [], capabilities: body.capabilities ?? DEFAULT_CAPS,
      configFields: body.configFields ?? [], requiredEnv: body.requiredEnv ?? [], externalServices: body.externalServices ?? [], access: body.access ?? 'free', priceCents: body.priceCents ?? 0,
      currency: body.currency ?? c.settings.regional().defaultCurrency, complexity: body.complexity ?? 'standard', status: 'draft', visibility: 'public', featured: body.featured ?? false,
      ownerId: user.id, reviewNotes: '', createdAt: now(), updatedAt: now(),
    });
    c.audit.record(user, req, { action: 'template.created', entityType: 'template', entityId: id, after: { name: body.name, slug } });
    return created(adminDto(T.get(id)));
  } });

  r.add({ method: 'GET', path: '/admin/templates/:id', summary: 'Template with versions, readiness and review history', tag: 'Admin · Templates', auth: { permission: 'template.view' }, module: mod, params: z.object({ id: z.string() }), handler: ({ params }) => {
    const t = resolve(params.id); if (!t) throw notFound('Template'); return adminDto(t);
  } });

  r.add({ method: 'PATCH', path: '/admin/templates/:id', summary: 'Edit catalogue metadata', tag: 'Admin · Templates', auth: { permission: 'template.edit_metadata' }, module: mod, params: z.object({ id: z.string() }), body: updateBody, handler: ({ params, body, user, req }) => {
    const t = resolve(params.id); if (!t) throw notFound('Template');
    if (t.status === 'archived') throw conflict('Restore the template before editing it.', 'TEMPLATE_ARCHIVED');
    if (body.featured !== undefined && body.featured !== !!t.featured && !hasPermission(user, 'template.publish')) throw forbidden('Only publishers can feature templates');
    if (body.category && !c.settings.categories().includes(body.category)) throw badRequest(`Unknown category. Choose one of: ${c.settings.categories().join(', ')}`);
    const nextAccess = body.access ?? t.access;
    const nextPrice = body.priceCents ?? t.priceCents;
    if (t.status === 'published' && nextAccess === 'paid' && nextPrice <= 0) throw new HttpError(422, 'VALIDATION_ERROR', 'Paid templates require a positive price.', [{ path: 'priceCents', message: 'Paid templates need a price greater than 0.' }]);
    const patch: Record<string, unknown> = { ...body }; if ('docsUrl' in body) patch.docsUrl = body.docsUrl || null; if ('demoUrl' in body) patch.demoUrl = body.demoUrl || null;
    const before: Record<string, unknown> = {}; for (const k of Object.keys(body)) before[k] = (t as any)[k];
    touch(t.id, patch);
    c.audit.record(user, req, { action: 'template.metadata_updated', entityType: 'template', entityId: t.id, before, after: body, meta: { status: t.status } });
    return adminDto(T.get(t.id));
  } });

  r.add({ method: 'GET', path: '/admin/templates/:id/preview', summary: 'Customer-facing preview of a template in any status', tag: 'Admin · Templates', auth: { permission: 'template.view' }, module: mod, params: z.object({ id: z.string() }), handler: ({ params }) => {
    const t = resolve(params.id); if (!t) throw notFound('Template');
    const vs = versionsOf(t.id); return toDetail(t, vs.find((v) => v.id === t.currentVersionId) ?? vs[0] ?? null);
  } });

  // =============== Versions (source pinning) ===============
  r.add({ method: 'POST', path: '/admin/templates/:id/versions', summary: 'Register a version pinned to a tag or commit', tag: 'Admin · Templates', auth: { permission: 'template.manage_source' }, module: mod, params: z.object({ id: z.string() }),
    body: z.object({ version: z.string().regex(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/, 'Use semantic versioning, e.g. 1.2.0'), refType: z.enum(['tag', 'commit']), ref: z.string().trim().min(1).max(120),
      sourceOrg: z.string().trim().min(1).max(80), sourceRepo: z.string().trim().min(1).max(100), commitSha: z.string().regex(/^[0-9a-f]{40}$/).optional(),
      releaseNotes: str(4000).default(''), compatibility: str(300).default(''), breakingChanges: str(1500).default('') }),
    handler: async ({ params, body, user, req }) => {
      const t = resolve(params.id); if (!t) throw notFound('Template');
      if (t.status === 'archived') throw conflict('Restore the template first.', 'TEMPLATE_ARCHIVED');
      const src = c.t.sources.find({ org: body.sourceOrg, repo: body.sourceRepo });
      if (!src || !src.active) throw new HttpError(422, 'SOURCE_NOT_APPROVED', 'That repository is not on the approved source list.');
      if (c.db.prepare('SELECT 1 FROM template_versions WHERE template_id = ? AND version = ?').get(t.id, body.version)) throw conflict(`Version ${body.version} already exists. Pinned versions are immutable; register a new version instead.`, 'VERSION_EXISTS');
      let sha: string;
      if (body.refType === 'commit' && body.commitSha && body.commitSha !== body.ref) throw new HttpError(422, 'VALIDATION_ERROR', 'ref and commitSha must match when pinning to a commit.', [{ path: 'commitSha', message: 'Must match ref.' }]);
      try { sha = await c.provisioner.resolveRef(body.sourceOrg, body.sourceRepo, body.refType, body.ref); }
      catch (e) { if (e instanceof ProvisionError) throw new HttpError(422, e.code, e.message); throw e; }
      const id = newId('ver');
      c.t.versions.insert({ id, templateId: t.id, version: body.version, refType: body.refType, ref: body.ref, commitSha: sha, sourceOrg: body.sourceOrg, sourceRepo: body.sourceRepo, releaseNotes: body.releaseNotes,
        compatibility: body.compatibility, breakingChanges: body.breakingChanges, checks: { ci: 'pending', security: 'pending', dependencies: 'pending', docs: 'pending', license: 'pending' }, status: 'draft', createdBy: user.id, createdAt: now() });
      touch(t.id, { sourceId: src.id });
      c.audit.record(user, req, { action: 'template.version_registered', entityType: 'template', entityId: t.id, after: { version: body.version, ref: body.ref, commitSha: sha, source: `${body.sourceOrg}/${body.sourceRepo}` } });
      return created(adminDto(T.get(t.id)));
    } });

  const checksBody = z.object({ ci: z.enum(['pending', 'passed', 'failed']), security: z.enum(['pending', 'passed', 'failed']), dependencies: z.enum(['pending', 'passed', 'failed']), docs: z.enum(['pending', 'passed', 'failed']), license: z.enum(['pending', 'passed', 'failed']) }).partial();
  r.add({ method: 'PUT', path: '/admin/templates/:id/versions/:vid/checks', summary: 'Record automated check results', tag: 'Admin · Templates', auth: { permission: 'template.manage_source' }, module: mod, params: z.object({ id: z.string(), vid: z.string() }), body: checksBody, handler: ({ params, body, user, req }) => {
    const t = resolve(params.id); const v = c.t.versions.get(params.vid); if (!t || !v || v.templateId !== t.id) throw notFound('Version');
    if (['published', 'superseded', 'deprecated'].includes(v.status)) throw conflict('Finalised versions are immutable.', 'VERSION_IMMUTABLE');
    const checks: VersionChecks = { ...v.checks, ...body }; c.t.versions.update(v.id, { checks });
    c.audit.record(user, req, { action: 'template.checks_recorded', entityType: 'template', entityId: t.id, before: v.checks, after: checks, meta: { version: v.version } });
    return adminDto(T.get(t.id));
  } });

  r.add({ method: 'POST', path: '/admin/templates/:id/versions/:vid/validate', summary: 'Re-resolve the pinned ref and compare with the stored commit', tag: 'Admin · Templates', auth: { permission: 'template.manage_source' }, module: mod, params: z.object({ id: z.string(), vid: z.string() }), handler: async ({ params }) => {
    const t = resolve(params.id); const v = c.t.versions.get(params.vid); if (!t || !v || v.templateId !== t.id) throw notFound('Version');
    const messages: string[] = []; let ok = true;
    const src = c.t.sources.find({ org: v.sourceOrg, repo: v.sourceRepo });
    if (!src?.active) { ok = false; messages.push('Source repository is no longer on the approved list.'); } else messages.push('Source repository is approved.');
    try {
      const sha = await c.provisioner.resolveRef(v.sourceOrg, v.sourceRepo, v.refType, v.ref);
      if (sha === v.commitSha) messages.push(`${v.refType === 'tag' ? 'Tag' : 'Commit'} resolves to the pinned commit ${v.commitSha.slice(0, 10)}.`);
      else { ok = false; messages.push(`The ${v.refType} now resolves to ${sha.slice(0, 10)}, not the pinned ${v.commitSha.slice(0, 10)}. Provisioning continues to use the pinned commit.`); }
    } catch (e) { ok = false; messages.push(e instanceof ProvisionError ? e.message : 'Could not reach the source host.'); }
    return { ok, messages };
  } });

  // =============== Lifecycle transitions ===============
  r.add({ method: 'POST', path: '/admin/templates/:id/transition', summary: 'Move a template/version through the review and publishing workflow', tag: 'Admin · Templates', auth: { permission: 'template.view' }, module: mod, params: z.object({ id: z.string() }),
    body: z.object({ action: z.enum(['submit', 'approve', 'reject', 'publish', 'unpublish', 'deprecate', 'archive', 'restore']), versionId: z.string().optional(), notes: str(2000).optional() }),
    handler: async ({ params, body, user, req }) => {
      const action = body.action as TemplateAction;
      if (!hasPermission(user, ACTION_PERMISSION[action])) throw forbidden(`This action requires the ${ACTION_PERMISSION[action]} permission.`);
      const t = resolve(params.id); if (!t) throw notFound('Template');
      const vs = versionsOf(t.id);
      let v: any = null;
      if (body.versionId) { v = vs.find((x) => x.id === body.versionId); if (!v) throw notFound('Version'); }
      else if (['unpublish', 'deprecate', 'archive', 'restore'].includes(action)) v = vs.find((x) => x.id === t.currentVersionId) ?? null;
      else v = vs.find((x) => defaultTargetStatus(action).includes(x.status)) ?? null;
      if ((action === 'reject') && !body.notes?.trim()) throw badRequest('Rejection requires review notes explaining what to change.');
      const plan = planTransition(action, t.status, v ? v.status : null);
      if (!plan.ok) throw conflict(plan.error, 'INVALID_TRANSITION');
      if (action === 'publish') {
        const failed = computeReadiness({ template: t, version: v, sourceApproved: sourceApproved(v) }).filter((x) => !x.ok && x.key !== 'approval');
        if (failed.length) throw new HttpError(422, 'NOT_READY_TO_PUBLISH', 'This template is not ready to be published.', failed);
      }
      const before = { status: t.status, version: v?.status ?? null };
      const run = c.db.transaction(() => {
        const tp: Record<string, unknown> = {};
        if (plan.plan.template) tp.status = plan.plan.template;
        if (v && plan.plan.version) {
          const vp: Record<string, unknown> = { status: plan.plan.version };
          if (action === 'approve') { vp.approvedBy = user.id; vp.approvedAt = now(); }
          if (action === 'publish') {
            vp.publishedAt = now();
            if (t.currentVersionId && t.currentVersionId !== v.id) c.t.versions.update(t.currentVersionId, { status: 'superseded' });
            tp.currentVersionId = v.id; tp.publishedAt = t.publishedAt ?? now();
          }
          c.t.versions.update(v.id, vp);
        }
        // Prevent any in-review side-version from being orphaned when the live template leaves published status.
        if (action === 'unpublish' || action === 'deprecate') {
          c.db.prepare("UPDATE template_versions SET status = 'draft' WHERE template_id = ? AND status = 'in_review'").run(t.id);
        }
        if (action === 'reject') tp.reviewNotes = body.notes;
        if (action === 'approve') tp.reviewNotes = '';
        touch(t.id, tp);
        if (action === 'approve' || action === 'reject') c.t.reviews.insert({ id: newId('rev'), templateId: t.id, versionId: v?.id ?? null, reviewerId: user.id, decision: action, notes: body.notes ?? '', createdAt: now() });
        c.audit.record(user, req, { action: `template.${action}`, entityType: 'template', entityId: t.id, before, after: { status: plan.plan.template ?? t.status, version: plan.plan.version ?? v?.status ?? null }, meta: { versionId: v?.id, version: v?.version, notes: body.notes } });
      });
      run();
      if (action === 'deprecate') {
        const projects = fromRows(c.db.prepare("SELECT id, name, owner_id FROM projects WHERE template_id = ? AND status != 'archived'").all(t.id)) as any[];
        for (const p of projects) await c.notify.notify(p.ownerId, { type: 'template_deprecated', title: `${t.name} was deprecated`, body: `Your project “${p.name}” is unchanged, but the template will no longer receive updates.`, link: `/projects/${p.id}` }, { template: 'template_deprecated', vars: { project: p.name, template: t.name, link: `${c.env.WEB_URL}/projects/${p.id}` } });
      }
      return adminDto(T.get(t.id));
    } });

  r.add({ method: 'POST', path: '/admin/templates/:id/reviews', summary: 'Add a review comment', tag: 'Admin · Templates', auth: { permission: 'template.review' }, module: mod, params: z.object({ id: z.string() }),
    body: z.object({ decision: z.literal('comment'), notes: str(2000).min(1), versionId: z.string().optional() }), handler: ({ params, body, user, req }) => {
      const t = resolve(params.id); if (!t) throw notFound('Template');
      c.t.reviews.insert({ id: newId('rev'), templateId: t.id, versionId: body.versionId ?? null, reviewerId: user.id, decision: 'comment', notes: body.notes, createdAt: now() });
      c.audit.record(user, req, { action: 'template.review_comment', entityType: 'template', entityId: t.id, meta: { notes: body.notes } });
      return adminDto(T.get(t.id));
    } });

  return r;
}
