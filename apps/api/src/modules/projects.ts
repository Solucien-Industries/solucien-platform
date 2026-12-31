import { z } from 'zod';
import { fromRows, now } from '@solucien/database';
import { newId, slugify } from '@solucien/utils';
import type { Project, ProvisioningJob } from '@solucien/types';
import { Routes, HttpError, badRequest, conflict, forbidden, notFound, created, accepted } from '../http';
import type { AppContext, AuthUser } from '../context';

export type ProjectRole = 'owner' | 'editor' | 'viewer';

export function projectDtoFactory(c: AppContext) {
  const jobOf = (projectId: string): ProvisioningJob | null => {
    const j = fromRows(c.db.prepare('SELECT * FROM provisioning_jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1').all(projectId))[0] as any;
    return j ?? null;
  };
  const roleOf = (p: any, userId: string): ProjectRole | null => {
    if (p.ownerId === userId) return 'owner';
    return (c.t.members.db.prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, userId) as { role: ProjectRole } | undefined)?.role ?? null;
  };
  function toProject(p: any, opts: { role?: ProjectRole; includeConfig?: boolean; withJob?: boolean; withMembers?: boolean; owner?: boolean } = {}): Project {
    const tpl = c.t.templates.get(p.templateId);
    const out: Project = {
      id: p.id, name: p.name, ownerId: p.ownerId, templateId: p.templateId, templateName: tpl?.name ?? 'Unknown template', templateSlug: tpl?.slug ?? '', templateVersionId: p.templateVersionId,
      versionLabel: p.versionLabel, commitSha: p.commitSha, status: p.status, repoUrl: p.repoUrl, repoFullName: p.repoFullName, mode: p.mode, createdAt: p.createdAt, updatedAt: p.updatedAt,
      lastActivityAt: p.lastActivityAt, myRole: opts.role ?? 'owner', accent: tpl?.accent, thumbnailStyle: tpl?.thumbnailStyle,
    };
    if (opts.owner) { const o = c.t.users.get(p.ownerId); out.ownerName = o?.name; out.ownerEmail = o?.email; }
    if (opts.includeConfig) out.config = p.config; else out.configRedacted = true;
    if (opts.withJob) out.job = jobOf(p.id);
    if (opts.withMembers) out.members = fromRows(c.db.prepare('SELECT m.user_id, m.role, m.added_at, u.email, u.name FROM project_members m JOIN users u ON u.id = m.user_id WHERE m.project_id = ?').all(p.id)) as any;
    return out;
  }
  return { toProject, roleOf, jobOf };
}

export function projectRoutes(c: AppContext): Routes {
  const r = new Routes(); const mod = 'marketplace' as const; const { toProject, roleOf } = projectDtoFactory(c);
  const id = z.object({ id: z.string() });

  /** Ownership/collaboration gate. Unauthorised callers get 404 so project existence never leaks. */
  function load(projectId: string, user: AuthUser, need: 'viewer' | 'editor' | 'owner') {
    const p = c.t.projects.get(projectId); const role = p ? roleOf(p, user.id) : null;
    if (!p || !role || p.status === 'archived') throw notFound('Project');
    const rank = { viewer: 0, editor: 1, owner: 2 };
    if (rank[role] < rank[need]) throw forbidden(need === 'owner' ? 'Only the project owner can do that.' : 'You have read-only access to this project.');
    return { p, role };
  }
  const full = (p: any, role: ProjectRole) => toProject(c.t.projects.get(p.id), { role, includeConfig: true, withJob: true, withMembers: true });

  function validateConfig(fields: any[], raw: Record<string, string | boolean>) {
    const problems: Array<{ path: string; message: string }> = [];
    for (const f of fields) {
      const val = raw[f.key];
      if (f.required && (val === undefined || val === '')) problems.push({ path: f.key, message: `${f.label} is required` });
      if (f.type === 'select' && val && f.options?.length && !f.options.includes(val)) problems.push({ path: f.key, message: `${f.label} must be one of: ${f.options.join(', ')}` });
      if (f.type === 'url' && val && !/^https?:\/\/\S+$/.test(String(val))) problems.push({ path: f.key, message: `${f.label} must be a valid URL` });
      if (f.type === 'color' && val && !/^#[0-9a-fA-F]{6}$/.test(String(val))) problems.push({ path: f.key, message: `${f.label} must be a hex colour` });
    }
    if (problems.length) throw new HttpError(422, 'VALIDATION_ERROR', 'Some configuration values need attention.', problems);
    const known = new Set(fields.map((f) => f.key));
    return Object.fromEntries(Object.entries(raw).filter(([k]) => known.has(k)));
  }

  r.add({ method: 'POST', path: '/projects', summary: 'Create a project from a published template', tag: 'Projects', module: mod, rateLimit: { max: 20, timeWindow: '1 minute' },
    body: z.object({ templateSlug: z.string().min(1), name: z.string().trim().min(2).max(60), config: z.record(z.union([z.string().max(500), z.boolean()])).default({}) }),
    handler: ({ body, user, req, reply }) => {
      const key = String(req.headers['idempotency-key'] ?? '').trim();
      if (key.length < 8 || key.length > 100) throw badRequest('An Idempotency-Key header (8–100 characters) is required.');
      const dup = c.t.projects.find({ ownerId: user.id, idempotencyKey: key });
      if (dup) { reply.code(200); return toProject(dup, { role: 'owner', withJob: true }); } // safe replay: no second project, no second repository

      const t = c.t.templates.find({ slug: body.templateSlug });
      const v = t?.currentVersionId ? c.t.versions.get(t.currentVersionId) : null;
      if (!t || t.status !== 'published' || t.visibility !== 'public' || v?.status !== 'published') throw new HttpError(409, 'TEMPLATE_UNAVAILABLE', 'This template is not available for new projects.');
      if (t.access === 'contact') throw new HttpError(403, 'CONTACT_SALES', 'This template is provided through our sales team.');
      if (t.access === 'paid' && !c.t.entitlements.find({ userId: user.id, templateId: t.id })) throw new HttpError(402, 'PAYMENT_REQUIRED', 'Purchase this template to create a project.');
      const config = validateConfig(t.configFields as any[], body.config);

      const pid = newId('prj'); const repoName = `${slugify(body.name, 36)}-${pid.slice(4, 10)}`;
      c.db.transaction(() => {
        c.t.projects.insert({ id: pid, ownerId: user.id, name: body.name, templateId: t.id, templateVersionId: v.id, versionLabel: v.version, commitSha: v.commitSha, status: 'provisioning', repoName, mode: c.provisioner.mode, config, idempotencyKey: key, createdAt: now(), updatedAt: now(), lastActivityAt: now() });
        c.jobs.enqueue(pid, user.id);
      })();
      c.audit.record(user, req, { action: 'project.created', entityType: 'project', entityId: pid, after: { name: body.name, template: t.slug, version: v.version, commit: v.commitSha } });
      c.jobs.kick();
      return accepted(toProject(c.t.projects.get(pid), { role: 'owner', withJob: true }));
    } });

  r.add({ method: 'GET', path: '/projects', summary: 'Projects I own or collaborate on', tag: 'Projects', module: mod, query: z.object({ q: z.string().trim().max(80).optional(), status: z.string().optional() }), handler: ({ user, query }) => {
    const rows = fromRows(c.db.prepare(`SELECT p.* FROM projects p WHERE p.status != 'archived' AND (p.owner_id = ? OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = ?)) ORDER BY p.last_activity_at DESC`).all(user.id, user.id)) as any[];
    return rows.filter((p) => (!query.status || p.status === query.status) && (!query.q || p.name.toLowerCase().includes(query.q.toLowerCase())))
      .map((p) => toProject(p, { role: roleOf(p, user.id)!, withJob: true, includeConfig: false }));
  } });

  r.add({ method: 'GET', path: '/projects/:id', summary: 'Project workspace data', tag: 'Projects', module: mod, params: id, handler: ({ params, user }) => { const { p, role } = load(params.id, user, 'viewer'); return full(p, role); } });

  r.add({ method: 'PATCH', path: '/projects/:id', summary: 'Rename a project', tag: 'Projects', module: mod, params: id, body: z.object({ name: z.string().trim().min(2).max(60) }), handler: ({ params, body, user, req }) => {
    const { p, role } = load(params.id, user, 'editor');
    c.t.projects.update(p.id, { name: body.name, updatedAt: now(), lastActivityAt: now() });
    c.audit.record(user, req, { action: 'project.renamed', entityType: 'project', entityId: p.id, before: { name: p.name }, after: { name: body.name } });
    return full(p, role);
  } });

  r.add({ method: 'PUT', path: '/projects/:id/config', summary: 'Update project configuration values', tag: 'Projects', module: mod, params: id, body: z.object({ config: z.record(z.union([z.string().max(500), z.boolean()])) }), handler: ({ params, body, user, req }) => {
    const { p, role } = load(params.id, user, 'editor');
    const tpl = c.t.templates.get(p.templateId);
    const config = validateConfig((tpl?.configFields ?? []) as any[], body.config);
    c.t.projects.update(p.id, { config, updatedAt: now(), lastActivityAt: now() });
    c.audit.record(user, req, { action: 'project.config_updated', entityType: 'project', entityId: p.id, meta: { keys: Object.keys(config) } });
    return full(p, role);
  } });

  r.add({ method: 'POST', path: '/projects/:id/retry', summary: 'Retry failed provisioning (safe, no duplicates)', tag: 'Projects', module: mod, params: id, rateLimit: { max: 10, timeWindow: '1 minute' }, handler: ({ params, user, req }) => {
    const { p, role } = load(params.id, user, 'owner');
    const job = c.jobs && fromRows(c.db.prepare('SELECT id FROM provisioning_jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1').all(p.id))[0] as { id: string } | undefined;
    if (!job || !c.jobs.retry(job.id)) throw conflict('Only failed or cancelled provisioning can be retried.', 'NOT_RETRYABLE');
    c.audit.record(user, req, { action: 'project.retry', entityType: 'project', entityId: p.id });
    return full(c.t.projects.get(p.id), role);
  } });

  r.add({ method: 'POST', path: '/projects/:id/members', summary: 'Share a project with an existing user', tag: 'Projects', module: mod, params: id, body: z.object({ email: z.string().trim().toLowerCase().email(), role: z.enum(['editor', 'viewer']) }), handler: async ({ params, body, user, req }) => {
    const { p, role } = load(params.id, user, 'owner');
    const target = c.t.users.find({ email: body.email });
    if (!target || target.status !== 'active') throw new HttpError(404, 'USER_NOT_FOUND', 'No active account uses that email. Ask them to register first.');
    if (target.id === p.ownerId) throw conflict('That person already owns this project.');
    c.db.prepare('INSERT INTO project_members (project_id, user_id, role, added_by, added_at) VALUES (?,?,?,?,?) ON CONFLICT(project_id, user_id) DO UPDATE SET role = excluded.role').run(p.id, target.id, body.role, user.id, now());
    c.audit.record(user, req, { action: 'project.member_added', entityType: 'project', entityId: p.id, after: { userId: target.id, role: body.role } });
    await c.notify.notify(target.id, { type: 'project_shared', title: `“${p.name}” was shared with you`, body: `${user.name} gave you ${body.role} access.`, link: `/projects/${p.id}` }, { template: 'project_shared', vars: { project: p.name, link: `${c.env.WEB_URL}/projects/${p.id}` } });
    return full(p, role);
  } });

  r.add({ method: 'DELETE', path: '/projects/:id/members/:userId', summary: 'Remove a collaborator', tag: 'Projects', module: mod, params: z.object({ id: z.string(), userId: z.string() }), handler: ({ params, user, req }) => {
    const { p, role } = load(params.id, user, 'owner');
    c.db.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').run(p.id, params.userId);
    c.audit.record(user, req, { action: 'project.member_removed', entityType: 'project', entityId: p.id, after: { userId: params.userId } });
    return full(p, role);
  } });

  r.add({ method: 'POST', path: '/projects/:id/archive', summary: 'Archive a project (requires typing its name)', tag: 'Projects', module: mod, params: id, body: z.object({ confirmName: z.string() }), handler: ({ params, body, user, req }) => {
    const { p } = load(params.id, user, 'owner');
    if (body.confirmName !== p.name) throw badRequest('The confirmation name does not match this project.');
    c.db.transaction(() => {
      c.t.projects.update(p.id, { status: 'archived', updatedAt: now() });
      c.db.prepare("UPDATE provisioning_jobs SET status = 'cancelled', finished_at = ?, updated_at = ? WHERE project_id = ? AND status = 'queued'").run(now(), now(), p.id);
      c.db.prepare("UPDATE provisioning_jobs SET cancel_requested = 1, updated_at = ? WHERE project_id = ? AND status = 'running'").run(now(), p.id);
    })();
    c.audit.record(user, req, { action: 'project.archived', entityType: 'project', entityId: p.id, meta: { repo: p.repoFullName, note: 'repository is retained' } });
    return { ok: true };
  } });

  r.add({ method: 'POST', path: '/projects/:id/transfer', summary: 'Transfer ownership to another user', tag: 'Projects', module: mod, params: id, body: z.object({ email: z.string().trim().toLowerCase().email(), confirmName: z.string() }), handler: async ({ params, body, user, req }) => {
    const { p } = load(params.id, user, 'owner');
    if (body.confirmName !== p.name) throw badRequest('The confirmation name does not match this project.');
    const target = c.t.users.find({ email: body.email });
    if (!target || target.status !== 'active') throw new HttpError(404, 'USER_NOT_FOUND', 'No active account uses that email.');
    if (target.id === user.id) throw badRequest('You already own this project.');
    c.db.transaction(() => {
      c.db.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').run(p.id, target.id);
      c.t.projects.update(p.id, { ownerId: target.id, updatedAt: now(), lastActivityAt: now() });
      c.db.prepare("INSERT INTO project_members (project_id, user_id, role, added_by, added_at) VALUES (?,?,'editor',?,?) ON CONFLICT DO NOTHING").run(p.id, user.id, user.id, now());
    })();
    c.audit.record(user, req, { action: 'project.transferred', entityType: 'project', entityId: p.id, before: { ownerId: user.id }, after: { ownerId: target.id } });
    await c.notify.notify(target.id, { type: 'project_shared', title: `You now own “${p.name}”`, body: `${user.name} transferred ownership to you.`, link: `/projects/${p.id}` });
    return { ok: true };
  } });

  // ----- notifications -----
  const nmod = 'notifications' as const;
  r.add({ method: 'GET', path: '/notifications', summary: 'My notifications', tag: 'Notifications', module: nmod, handler: ({ user }) => ({
    items: fromRows(c.db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 50').all(user.id)),
    unread: (c.db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL').get(user.id) as { n: number }).n,
  }) });
  r.add({ method: 'POST', path: '/notifications/:id/read', summary: 'Mark one as read', tag: 'Notifications', module: nmod, params: id, handler: ({ params, user }) => { c.db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL').run(now(), params.id, user.id); return { ok: true }; } });
  r.add({ method: 'POST', path: '/notifications/read-all', summary: 'Mark all as read', tag: 'Notifications', module: nmod, handler: ({ user }) => { c.db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(now(), user.id); return { ok: true }; } });
  void created;
  return r;
}
