import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ALL_PERMISSIONS, PERMISSIONS, hasPermission, isPermission } from '@solucien/permissions';
import { isMethod } from '@solucien/payments';
import { BrandSchema, PaymentSettingsSchema, RegionalSchema, MODULES } from '@solucien/config';
import { fromRows, now } from '@solucien/database';
import { newId } from '@solucien/utils';
import type { DashboardStats, SeriesPoint, TemplateStatus } from '@solucien/types';
import { Routes, HttpError, badRequest, conflict, forbidden, notFound, paged, created, pageQuery, offset } from '../http';
import type { AppContext } from '../context';
import { projectDtoFactory } from './projects';
import { defaultAuthSettings } from '../services/settings';

const MAGIC: Array<{ mime: string; test: (b: Buffer) => boolean }> = [
  { mime: 'image/png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/webp', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
];

function lastDays(n: number): string[] {
  return Array.from({ length: n }, (_, i) => new Date(Date.now() - (n - 1 - i) * 86400_000).toISOString().slice(0, 10));
}

export function adminRoutes(c: AppContext): Routes {
  const r = new Routes(); const id = z.object({ id: z.string() }); const { toProject } = projectDtoFactory(c);
  const mod = 'marketplace' as const;

  // ================= Dashboard =================
  r.add({ method: 'GET', path: '/admin/dashboard', summary: 'Operational dashboard', tag: 'Admin · Dashboard', auth: { permission: 'dashboard.view' }, query: z.object({ days: z.coerce.number().int().refine((d) => [7, 14, 30].includes(d), 'Must be 7, 14 or 30').default(14) }), handler: ({ query }): DashboardStats => {
    const days = query.days;
    const n = (sql: string, ...a: any[]) => (c.db.prepare(sql).get(...a) as { n: number }).n;
    const templates: Record<string, number> = {};
    for (const row of c.db.prepare('SELECT status, COUNT(*) n FROM templates GROUP BY status').all() as any[]) templates[row.status] = row.n;
    const ok = n("SELECT COUNT(*) n FROM provisioning_jobs WHERE status = 'succeeded'"); const bad = n("SELECT COUNT(*) n FROM provisioning_jobs WHERE status = 'failed'");
    const cur = c.settings.regional().defaultCurrency;
    const series = (sql: string, ...a: any[]): SeriesPoint[] => {
      const map = new Map((c.db.prepare(sql).all(...a) as any[]).map((x) => [x.d, x.v]));
      return lastDays(days).map((date) => ({ date, value: Number(map.get(date) ?? 0) }));
    };
    const since = new Date(Date.now() - days * 86400_000).toISOString();
    return {
      users: n('SELECT COUNT(*) n FROM users'), customers: n("SELECT COUNT(*) n FROM users WHERE role = 'user'"), templates, projects: n("SELECT COUNT(*) n FROM projects WHERE status != 'archived'"),
      activeProvisioning: n("SELECT COUNT(*) n FROM provisioning_jobs WHERE status IN ('queued','running')"), provisioningSuccessRate: ok + bad ? Math.round((ok / (ok + bad)) * 1000) / 10 : null,
      revenueMinor: n("SELECT COALESCE(SUM(amount_minor - refunded_minor),0) n FROM transactions WHERE currency = ? AND status IN ('succeeded','partially_refunded','refunded')", cur),
      transactions: n("SELECT COUNT(*) n FROM transactions WHERE currency = ? AND status IN ('succeeded','partially_refunded','refunded')", cur),
      signups: series('SELECT substr(created_at,1,10) d, COUNT(*) v FROM users WHERE created_at >= ? GROUP BY d', since),
      projectsByDay: series('SELECT substr(created_at,1,10) d, COUNT(*) v FROM projects WHERE created_at >= ? GROUP BY d', since),
      revenueByDay: series("SELECT substr(created_at,1,10) d, SUM(amount_minor - refunded_minor) v FROM transactions WHERE created_at >= ? AND currency = ? AND status IN ('succeeded','partially_refunded','refunded') GROUP BY d", since, cur),
      topTemplates: c.db.prepare('SELECT t.id, t.name, COUNT(p.id) projects FROM templates t JOIN projects p ON p.template_id = t.id GROUP BY t.id ORDER BY projects DESC LIMIT 5').all() as any,
      repeatedFailures: c.db.prepare("SELECT t.id templateId, t.name, COUNT(*) failures FROM provisioning_jobs j JOIN projects p ON p.id = j.project_id JOIN templates t ON t.id = p.template_id WHERE j.status = 'failed' GROUP BY t.id ORDER BY failures DESC LIMIT 5").all() as any,
    };
  } });

  // ================= Users & roles =================
  r.add({ method: 'GET', path: '/admin/users', summary: 'List users', tag: 'Admin · Users', auth: { permission: 'user.view' }, query: pageQuery.extend({ q: z.string().trim().max(100).optional(), role: z.string().optional() }), handler: ({ query: q }) => {
    const where: string[] = []; const args: unknown[] = [];
    if (q.q) { where.push('(u.email LIKE ? OR u.name LIKE ?)'); args.push(`%${q.q}%`, `%${q.q}%`); }
    if (q.role) { where.push('u.role = ?'); args.push(q.role); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (c.db.prepare(`SELECT COUNT(*) n FROM users u ${w}`).get(...(args as any[])) as { n: number }).n;
    const rows = fromRows(c.db.prepare(`SELECT u.id, u.email, u.name, u.role, u.status, u.email_verified_at, u.last_login_at, u.created_at, (SELECT COUNT(*) FROM projects p WHERE p.owner_id = u.id AND p.status != 'archived') project_count FROM users u ${w} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`).all(...(args as any[]), q.pageSize, offset(q)));
    return paged(rows, q.page, q.pageSize, total);
  } });

  r.add({ method: 'PATCH', path: '/admin/users/:id', summary: 'Change a user’s role or status', tag: 'Admin · Users', auth: { anyOf: ['user.manage', 'role.manage'] }, params: id,
    body: z.object({ role: z.string().optional(), status: z.enum(['active', 'suspended']).optional() }), handler: ({ params, body, user, req }) => {
      const target = c.t.users.get(params.id); if (!target) throw notFound('User');
      if (target.id === user.id) throw forbidden('You cannot change your own role or status.');
      const isRoot = (u: { permissions: string[] }) => u.permissions.includes('*');
      if (c.rbac.permissionsFor(target.role).includes('*') && !isRoot(user)) throw forbidden('Only a super admin can modify a super admin.');
      const patch: Record<string, unknown> = {};
      if (body.role !== undefined && body.role !== target.role) {
        if (!hasPermission(user, 'role.manage')) throw forbidden('Changing roles requires the role.manage permission.');
        if (!c.rbac.exists(body.role)) throw badRequest('Unknown role.');
        if (c.rbac.permissionsFor(body.role).includes('*') && !isRoot(user)) throw forbidden('Only a super admin can grant the super admin role.');
        patch.role = body.role;
      }
      if (body.status !== undefined && body.status !== target.status) {
        if (!hasPermission(user, 'user.manage')) throw forbidden('Changing status requires the user.manage permission.');
        patch.status = body.status;
      }
      const userDto = (u: any) => ({ id: u.id, email: u.email, name: u.name, role: u.role, status: u.status, emailVerifiedAt: u.emailVerifiedAt, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt });
      if (!Object.keys(patch).length) return userDto(target);
      c.t.users.update(target.id, { ...patch, updatedAt: now() });
      if (patch.role || patch.status === 'suspended') c.sessions.revokeAllForUser(target.id); // permissions changed: force re-authentication
      c.audit.record(user, req, { action: patch.role ? 'user.role_changed' : 'user.status_changed', entityType: 'user', entityId: target.id, before: { role: target.role, status: target.status }, after: { role: patch.role ?? target.role, status: patch.status ?? target.status }, meta: { email: target.email } });
      return userDto(c.t.users.get(target.id));
    } });

  r.add({ method: 'GET', path: '/admin/roles', summary: 'Roles and the permission catalogue', tag: 'Admin · Roles', auth: { permission: 'role.view' }, handler: () => ({
    roles: fromRows(c.db.prepare('SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role = r.id) user_count FROM roles r ORDER BY r.is_system DESC, r.label').all()).map((x: any) => ({ id: x.id, label: x.label, description: x.description, permissions: x.permissions, isSystem: !!x.isSystem, userCount: x.userCount })),
    permissions: ALL_PERMISSIONS.map((p) => ({ id: p, description: PERMISSIONS[p] })),
  }) });

  const roleBody = z.object({ label: z.string().trim().min(2).max(40), description: z.string().trim().max(200).default(''), permissions: z.array(z.string()).max(60) });
  const validatePerms = (perms: string[], actor: { permissions: string[] }) => {
    const bad = perms.filter((p) => !isPermission(p));
    if (bad.length) throw badRequest(`Unknown permissions: ${bad.join(', ')}`);
    const dedup = [...new Set(perms)];
    if (!actor.permissions.includes('*')) {
      const escalated = dedup.filter((p) => !actor.permissions.includes(p));
      if (escalated.length) throw forbidden(`You cannot grant permissions you do not hold: ${escalated.join(', ')}`);
    }
    return dedup;
  };

  r.add({ method: 'PUT', path: '/admin/roles/:id', summary: 'Edit a role’s permissions', tag: 'Admin · Roles', auth: { permission: 'role.manage' }, params: id, body: roleBody, handler: ({ params, body, user, req }) => {
    const role = c.t.roles.get(params.id); if (!role) throw notFound('Role');
    if (role.id === 'super_admin') throw forbidden('The super admin role is fixed.');
    const perms = validatePerms(body.permissions, user);
    c.t.roles.update(role.id, { label: body.label, description: body.description, permissions: perms, updatedAt: now() });
    c.audit.record(user, req, { action: 'role.updated', entityType: 'role', entityId: role.id, before: { permissions: role.permissions }, after: { permissions: perms } });
    return { id: role.id, label: body.label, description: body.description, permissions: perms, isSystem: !!role.isSystem };
  } });
  r.add({ method: 'POST', path: '/admin/roles', summary: 'Create a custom role', tag: 'Admin · Roles', auth: { permission: 'role.manage' }, body: roleBody.extend({ id: z.string().regex(/^[a-z][a-z0-9_]{2,30}$/) }), handler: ({ body, user, req }) => {
    if (c.t.roles.get(body.id)) throw conflict('A role with that id already exists.');
    const perms = validatePerms(body.permissions, user);
    c.t.roles.insert({ id: body.id, label: body.label, description: body.description, permissions: perms, isSystem: false, createdAt: now(), updatedAt: now() });
    c.audit.record(user, req, { action: 'role.created', entityType: 'role', entityId: body.id, after: { permissions: perms } });
    return created({ id: body.id, label: body.label, description: body.description, permissions: perms, isSystem: false });
  } });

  // ================= Platform configuration =================
  const configDto = () => ({ modules: c.settings.modules(), brand: c.settings.brand(), auth: c.settings.auth(), regional: c.settings.regional(), categories: c.settings.categories(), payments: c.settings.payments() });
  r.add({ method: 'GET', path: '/admin/config', summary: 'Platform configuration (non-secret)', tag: 'Admin · Config', auth: { anyOf: ['config.view', 'payment.view'] }, handler: ({ user }) => {
    const cfg = configDto();
    // payment.view alone may see payment settings only — never branding, modules or auth configuration.
    return hasPermission(user, 'config.view') ? cfg : ({ payments: cfg.payments } as unknown as typeof cfg);
  } });
  r.add({ method: 'PATCH', path: '/admin/config', summary: 'Update modules, auth methods, branding, regional and payment settings', tag: 'Admin · Config', auth: { anyOf: ['config.manage', 'payment.configure'] },
    body: z.object({
      modules: z.object(Object.fromEntries(Object.keys(MODULES).map((k) => [k, z.boolean()])) as Record<string, z.ZodBoolean>).partial().optional(),
      brand: BrandSchema.partial().optional(), auth: z.record(z.boolean()).optional(), regional: RegionalSchema.partial().optional(),
      categories: z.array(z.string().trim().min(2).max(60)).min(1).max(30).optional(), payments: PaymentSettingsSchema.partial().optional(),
    }), handler: ({ body, user, req }) => {
      const before = configDto();
      for (const key of ['modules', 'brand', 'auth', 'regional', 'categories'] as const) if (body[key] !== undefined && !hasPermission(user, 'config.manage')) throw forbidden('Changing this setting requires config.manage.');
      if (body.payments !== undefined && !hasPermission(user, 'payment.configure')) throw forbidden('Changing payment settings requires payment.configure.');
      const s = c.settings;
      if (body.modules) s.set('modules', { ...s.modules(), ...body.modules }, user.id);
      if (body.brand) s.set('brand', { ...s.brand(), ...body.brand }, user.id);
      if (body.auth) { const merged = { ...defaultAuthSettings(), ...s.auth(), ...body.auth, password: true }; s.set('auth', merged, user.id); }
      if (body.regional) {
        const rg = { ...s.regional(), ...body.regional }; if (!rg.currencies.includes(rg.defaultCurrency)) throw badRequest('The default currency must be one of the enabled currencies.'); s.set('regional', rg, user.id);
      }
      if (body.categories) s.set('categories', body.categories, user.id);
      if (body.payments) {
        if (body.payments.methods) {
          const invalid = body.payments.methods.filter((m) => !isMethod(m));
          if (invalid.length) throw badRequest(`Unknown payment methods: ${invalid.join(', ')}`);
        }
        if (c.env.NODE_ENV === 'production' && body.payments.providers?.some((p) => p.id === 'sandbox' && p.enabled)) {
          throw badRequest('The sandbox payment provider cannot be enabled in production.');
        }
        const nextPayments = { ...s.payments(), ...body.payments };
        if (c.env.NODE_ENV === 'production') nextPayments.providers = nextPayments.providers.map((p) => (p.id === 'sandbox' ? { ...p, enabled: false } : p));
        s.set('payments', nextPayments, user.id);
      }
      const after = configDto();
      c.audit.record(user, req, { action: 'config.updated', entityType: 'config', entityId: 'platform', before, after, meta: { keys: Object.keys(body) } });
      return after;
    } });

  // ================= Audit =================
  r.add({ method: 'GET', path: '/admin/audit', summary: 'Audit trail', tag: 'Admin · Audit', auth: { anyOf: ['audit.view', 'template.view'] }, query: pageQuery.extend({ entityType: z.string().optional(), entityId: z.string().optional(), action: z.string().optional() }), handler: ({ query: q, user }) => {
    if (!hasPermission(user, 'audit.view') && q.entityType !== 'template') throw forbidden('Viewing the full audit log requires audit.view.');
    const { items, total } = c.audit.list({ ...q, limit: q.pageSize, offset: offset(q) });
    return paged(items, q.page, q.pageSize, total);
  } });

  // ================= Assets =================
  r.add({ method: 'POST', path: '/admin/assets', summary: 'Upload a preview image (PNG, JPEG or WebP, max 2 MB)', tag: 'Admin · Assets', auth: { anyOf: ['template.edit_metadata', 'config.manage'] },
    body: z.object({ filename: z.string().trim().min(1).max(120), mime: z.string(), dataBase64: z.string().max(3_000_000) }), handler: ({ body, user, req }) => {
      const buf = Buffer.from(body.dataBase64, 'base64');
      if (buf.length === 0 || buf.length > 2 * 1024 * 1024) throw badRequest('Images must be between 1 byte and 2 MB.');
      const detected = MAGIC.find((m) => m.test(buf))?.mime;
      if (!detected || detected !== body.mime) throw new HttpError(415, 'UNSUPPORTED_MEDIA', 'Only genuine PNG, JPEG or WebP images are accepted.');
      const aid = newId('ast');
      c.t.assets.insert({ id: aid, filename: body.filename.replace(/[^\w.\- ]/g, '_'), mime: detected, size: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), data: buf, createdBy: user.id, createdAt: now() });
      c.audit.record(user, req, { action: 'asset.uploaded', entityType: 'asset', entityId: aid, meta: { size: buf.length, mime: detected } });
      return created({ id: aid, url: `/api/v1/assets/${aid}` });
    } });
  r.add({ method: 'GET', path: '/assets/:id', summary: 'Serve an uploaded asset', tag: 'Assets', auth: 'public', raw: true, params: id, handler: ({ params, reply }) => {
    const a = c.db.prepare('SELECT mime, data, sha256 FROM assets WHERE id = ?').get(params.id) as { mime: string; data: Buffer; sha256: string } | undefined;
    if (!a) throw notFound('Asset');
    return reply.header('Content-Type', a.mime).header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'public, max-age=31536000, immutable').header('ETag', `"${a.sha256}"`).send(a.data);
  } });

  // ================= Sources & GitHub =================
  r.add({ method: 'GET', path: '/admin/sources', summary: 'Approved template source repositories', tag: 'Admin · Sources', auth: { permission: 'template.view' }, module: mod, handler: () => fromRows(c.db.prepare('SELECT * FROM approved_sources ORDER BY org, repo').all()).map((s: any) => ({ ...s, active: !!s.active })) });
  r.add({ method: 'POST', path: '/admin/sources', summary: 'Approve a source repository', tag: 'Admin · Sources', auth: { permission: 'template.manage_source' }, module: mod,
    body: z.object({ org: z.string().trim().regex(/^[A-Za-z0-9-]{1,39}$/), repo: z.string().trim().regex(/^[A-Za-z0-9._-]{1,100}$/), description: z.string().trim().max(200).default('') }), handler: ({ body, user, req }) => {
      const ex = c.t.sources.find({ org: body.org, repo: body.repo });
      if (ex) { c.t.sources.update(ex.id, { active: true, description: body.description || ex.description }); return { ...c.t.sources.get(ex.id), active: true }; }
      const sid = newId('src'); c.t.sources.insert({ id: sid, org: body.org, repo: body.repo, description: body.description, active: true, createdBy: user.id, createdAt: now() });
      c.audit.record(user, req, { action: 'source.approved', entityType: 'source', entityId: sid, after: { source: `${body.org}/${body.repo}` } });
      return created({ ...c.t.sources.get(sid), active: true });
    } });
  r.add({ method: 'DELETE', path: '/admin/sources/:id', summary: 'Revoke approval for a source (existing pinned versions keep their record)', tag: 'Admin · Sources', auth: { permission: 'template.manage_source' }, module: mod, params: id, handler: ({ params, user, req }) => {
    const s = c.t.sources.get(params.id); if (!s) throw notFound('Source');
    c.t.sources.update(s.id, { active: false });
    c.audit.record(user, req, { action: 'source.revoked', entityType: 'source', entityId: s.id, after: { source: `${s.org}/${s.repo}` } });
    return { ok: true };
  } });

  const ghCreds = () => ({ appId: c.secrets.get('github.appId') ?? c.env.GITHUB_APP_ID, installationId: c.secrets.get('github.installationId') ?? c.env.GITHUB_INSTALLATION_ID, sourceInstallationId: c.secrets.get('github.sourceInstallationId') ?? c.env.GITHUB_SOURCE_INSTALLATION_ID, privateKey: c.secrets.get('github.privateKey') ?? c.env.GITHUB_PRIVATE_KEY });
  const ghView = async () => {
    const h = await c.provisioner.health(); const cr = ghCreds();
    return { ...h, appId: cr.appId ? `••••${cr.appId.slice(-3)}` : null, installationId: cr.installationId ? `••••${cr.installationId.slice(-3)}` : null, privateKeyConfigured: !!cr.privateKey };
  };
  r.add({ method: 'GET', path: '/admin/github/connection', summary: 'GitHub connection status (secrets masked)', tag: 'Admin · Sources', auth: { permission: 'template.view' }, module: mod, handler: () => ghView() });
  r.add({ method: 'POST', path: '/admin/github/connection/test', summary: 'Run a live health check', tag: 'Admin · Sources', auth: { permission: 'template.manage_source' }, module: mod, handler: async ({ user, req }) => {
    const v = await ghView(); c.audit.record(user, req, { action: 'github.health_checked', entityType: 'github', entityId: 'connection', meta: { healthy: v.healthy } }); return v;
  } });
  r.add({ method: 'PUT', path: '/admin/github/secrets', summary: 'Store GitHub App credentials (write-only, encrypted at rest)', tag: 'Admin · Sources', auth: { permission: 'template.manage_source' }, module: mod,
    body: z.object({ appId: z.string().trim().regex(/^\d+$/), installationId: z.string().trim().regex(/^\d+$/), sourceInstallationId: z.string().trim().regex(/^\d+$/).optional(), privateKey: z.string().trim().min(100).max(5000).refine((k) => k.includes('PRIVATE KEY'), 'Expected a PEM private key') }), handler: async ({ body, user, req }) => {
      c.secrets.set('github.appId', body.appId, user.id); c.secrets.set('github.installationId', body.installationId, user.id); c.secrets.set('github.privateKey', body.privateKey, user.id);
      if (body.sourceInstallationId) c.secrets.set('github.sourceInstallationId', body.sourceInstallationId, user.id);
      c.provisioner.invalidateToken?.();
      c.audit.record(user, req, { action: 'github.credentials_updated', entityType: 'github', entityId: 'connection', meta: { appId: `••••${body.appId.slice(-3)}` } }); // never the key
      return ghView();
    } });
  r.add({ method: 'GET', path: '/admin/github/repositories', summary: 'Repositories in the template source organisation', tag: 'Admin · Sources', auth: { permission: 'template.manage_source' }, module: mod, handler: async () => {
    const org = c.env.TEMPLATE_SOURCE_ORG;
    let repos: Awaited<ReturnType<typeof c.provisioner.listOrgRepos>> = [];
    try { repos = await c.provisioner.listOrgRepos(org); } catch (e) { throw new HttpError(502, 'GITHUB_REQUEST_FAILED', e instanceof Error ? e.message : 'Could not reach GitHub.'); }
    const approved = new Set((fromRows(c.db.prepare('SELECT org, repo FROM approved_sources WHERE active = 1').all()) as any[]).filter((s) => s.org.toLowerCase() === org.toLowerCase()).map((s) => s.repo.toLowerCase()));
    return { org, mode: c.provisioner.mode, repositories: repos.filter((r) => !r.archived).map((r) => ({ ...r, approved: approved.has(r.name.toLowerCase()) })) };
  } });
  r.add({ method: 'GET', path: '/admin/github/releases', summary: 'Tags available in an approved source', tag: 'Admin · Sources', auth: { permission: 'template.manage_source' }, module: mod, query: z.object({ sourceId: z.string() }), handler: async ({ query }) => {
    const s = c.t.sources.get(query.sourceId); if (!s || !s.active) throw notFound('Source'); return c.provisioner.listReleases(s.org, s.repo);
  } });

  // ================= Provisioning operations =================
  const jobSelect = `SELECT j.*, p.name project_name, t.name template_name, u.email owner_email FROM provisioning_jobs j JOIN projects p ON p.id = j.project_id JOIN templates t ON t.id = p.template_id JOIN users u ON u.id = p.owner_id`;
  r.add({ method: 'GET', path: '/admin/provisioning/summary', summary: 'Provisioning health summary', tag: 'Admin · Provisioning', auth: { permission: 'template.view_provisioning' }, module: mod, handler: () => {
    const n = (s: string) => (c.db.prepare('SELECT COUNT(*) n FROM provisioning_jobs WHERE status = ?').get(s) as { n: number }).n;
    const succeeded = n('succeeded'), failed = n('failed');
    return { total: (c.db.prepare('SELECT COUNT(*) n FROM provisioning_jobs').get() as { n: number }).n, succeeded, failed, active: n('queued') + n('running'), successRate: succeeded + failed ? Math.round((succeeded / (succeeded + failed)) * 1000) / 10 : null,
      failuresByTemplate: c.db.prepare("SELECT t.id templateId, t.name, COUNT(*) failures FROM provisioning_jobs j JOIN projects p ON p.id = j.project_id JOIN templates t ON t.id = p.template_id WHERE j.status = 'failed' GROUP BY t.id ORDER BY failures DESC").all() };
  } });
  r.add({ method: 'GET', path: '/admin/provisioning', summary: 'Provisioning jobs', tag: 'Admin · Provisioning', auth: { permission: 'template.view_provisioning' }, module: mod, query: pageQuery.extend({ status: z.string().optional() }), handler: ({ query: q }) => {
    const w = q.status ? 'WHERE j.status = ?' : ''; const a = q.status ? [q.status] : [];
    const total = (c.db.prepare(`SELECT COUNT(*) n FROM provisioning_jobs j ${w}`).get(...a) as { n: number }).n;
    return paged(fromRows(c.db.prepare(`${jobSelect} ${w} ORDER BY j.updated_at DESC LIMIT ? OFFSET ?`).all(...a, q.pageSize, offset(q))), q.page, q.pageSize, total);
  } });
  r.add({ method: 'GET', path: '/admin/provisioning/:id', summary: 'Provisioning job detail', tag: 'Admin · Provisioning', auth: { permission: 'template.view_provisioning' }, module: mod, params: id, handler: ({ params }) => {
    const j = fromRows(c.db.prepare(`${jobSelect} WHERE j.id = ?`).all(params.id))[0]; if (!j) throw notFound('Job'); return j;
  } });
  r.add({ method: 'POST', path: '/admin/provisioning/:id/retry', summary: 'Retry a failed job', tag: 'Admin · Provisioning', auth: { permission: 'template.retry_provisioning' }, module: mod, params: id, handler: ({ params, user, req }) => {
    if (!c.jobs.retry(params.id)) throw conflict('Only failed or cancelled jobs can be retried.', 'NOT_RETRYABLE');
    c.audit.record(user, req, { action: 'provisioning.retried', entityType: 'provisioning_job', entityId: params.id });
    return fromRows(c.db.prepare(`${jobSelect} WHERE j.id = ?`).all(params.id))[0];
  } });
  r.add({ method: 'POST', path: '/admin/provisioning/:id/cancel', summary: 'Cancel a queued or running job', tag: 'Admin · Provisioning', auth: { permission: 'template.cancel_provisioning' }, module: mod, params: id, handler: ({ params, user, req }) => {
    if (!c.jobs.cancel(params.id)) throw conflict('Only queued or running jobs can be cancelled.', 'NOT_CANCELLABLE');
    c.audit.record(user, req, { action: 'provisioning.cancelled', entityType: 'provisioning_job', entityId: params.id });
    return fromRows(c.db.prepare(`${jobSelect} WHERE j.id = ?`).all(params.id))[0];
  } });

  // ================= Support: customer projects (private data redacted) =================
  const activeGrant = (projectId: string, userId: string) => c.db.prepare('SELECT * FROM project_access_grants WHERE project_id = ? AND granted_to = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY expires_at DESC LIMIT 1').get(projectId, userId, now());
  r.add({ method: 'GET', path: '/admin/projects', summary: 'Search customer projects', tag: 'Admin · Projects', auth: { permission: 'project.support_view' }, module: mod, query: pageQuery.extend({ q: z.string().trim().max(100).optional(), status: z.string().optional() }), handler: ({ query: q }) => {
    const where: string[] = []; const args: unknown[] = [];
    if (q.q) { where.push('(p.name LIKE ? OR u.email LIKE ? OR p.id LIKE ?)'); args.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    if (q.status) { where.push('p.status = ?'); args.push(q.status); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (c.db.prepare(`SELECT COUNT(*) n FROM projects p JOIN users u ON u.id = p.owner_id ${w}`).get(...(args as any[])) as { n: number }).n;
    const rows = fromRows(c.db.prepare(`SELECT p.* FROM projects p JOIN users u ON u.id = p.owner_id ${w} ORDER BY p.last_activity_at DESC LIMIT ? OFFSET ?`).all(...(args as any[]), q.pageSize, offset(q)));
    return paged(rows.map((p: any) => toProject(p, { owner: true, withJob: true })), q.page, q.pageSize, total);
  } });
  r.add({ method: 'GET', path: '/admin/projects/:id', summary: 'Support view of a project (config hidden without an access grant)', tag: 'Admin · Projects', auth: { permission: 'project.support_view' }, module: mod, params: id, handler: ({ params, user, req }) => {
    const p = c.t.projects.get(params.id); if (!p) throw notFound('Project');
    const grant = activeGrant(p.id, user.id);
    if (grant) c.audit.record(user, req, { action: 'project.private_data_viewed', entityType: 'project', entityId: p.id, meta: { grantId: (grant as any).id } });
    return { ...toProject(p, { owner: true, withJob: true, withMembers: true, includeConfig: !!grant }),
      history: fromRows(c.db.prepare('SELECT * FROM provisioning_jobs WHERE project_id = ? ORDER BY created_at DESC').all(p.id)),
      grants: fromRows(c.db.prepare('SELECT id, granted_to, reason, expires_at FROM project_access_grants WHERE project_id = ? AND revoked_at IS NULL AND expires_at > ?').all(p.id, now())) };
  } });
  r.add({ method: 'POST', path: '/admin/projects/:id/access-grants', summary: 'Authorise time-limited access to private project data (audited)', tag: 'Admin · Projects', auth: { permission: 'project.grant_access' }, module: mod, params: id,
    body: z.object({ reason: z.string().trim().min(10).max(500), hours: z.number().int().min(1).max(24) }), handler: ({ params, body, user, req }) => {
      const p = c.t.projects.get(params.id); if (!p) throw notFound('Project');
      const expiresAt = new Date(Date.now() + body.hours * 3600_000).toISOString(); const gid = newId('grt');
      c.t.grants.insert({ id: gid, projectId: p.id, grantedTo: user.id, grantedBy: user.id, reason: body.reason, expiresAt, createdAt: now() });
      c.audit.record(user, req, { action: 'project.access_granted', entityType: 'project', entityId: p.id, meta: { reason: body.reason, expiresAt } });
      return created({ id: gid, expiresAt });
    } });
  r.add({ method: 'DELETE', path: '/admin/projects/:id/access-grants/:grantId', summary: 'Revoke a project access grant early (audited)', tag: 'Admin · Projects', auth: { permission: 'project.grant_access' }, module: mod,
    params: z.object({ id: z.string(), grantId: z.string() }), handler: ({ params, user, req }) => {
      const g = c.db.prepare('SELECT * FROM project_access_grants WHERE id = ? AND project_id = ?').get(params.grantId, params.id) as { id: string; revoked_at: string | null } | undefined;
      if (!g) throw notFound('Access grant');
      if (!g.revoked_at) {
        c.db.prepare('UPDATE project_access_grants SET revoked_at = ? WHERE id = ?').run(now(), g.id);
        c.audit.record(user, req, { action: 'project.access_revoked', entityType: 'project', entityId: params.id, meta: { grantId: g.id } });
      }
      return { ok: true };
    } });

  void ({} as TemplateStatus);
  return r;
}
