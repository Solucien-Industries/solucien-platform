import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { fromRow, fromRows, now } from '@solucien/database';
import { newId } from '@solucien/utils';
import type { BrandKitDto, FavoriteCollectionDto, PreviewCommentDto, PreviewShareDto, ProjectSnapshotDto, PublicPreviewDto } from '@solucien/types';
import { Routes, badRequest, forbidden, notFound, created, HttpError } from '../http';
import type { AppContext, AuthUser } from '../context';

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const fontPairing = z.enum(['inter', 'editorial', 'modern', 'mono']);
const sectionSchema = z.object({ id: z.string().trim().min(1).max(40), label: z.string().trim().min(1).max(60), visible: z.boolean() });
const configValue = z.union([z.string().max(500), z.boolean()]);

function projectRole(c: AppContext, projectId: string, user: AuthUser): 'owner' | 'editor' | 'viewer' | null {
  const p = c.t.projects.get(projectId);
  if (!p || p.status === 'archived') return null;
  if (p.ownerId === user.id) return 'owner';
  const m = c.db.prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, user.id) as { role: 'editor' | 'viewer' } | undefined;
  return m?.role ?? null;
}

function isTeamMember(c: AppContext, teamId: string, userId: string): boolean {
  const row = c.db.prepare('SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, userId);
  return !!row;
}

function sniffImageMime(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

function mapBrandKit(row: any): BrandKitDto {
  const r = fromRow<any>(row)!;
  return {
    id: r.id,
    userId: r.userId,
    teamId: r.teamId ?? null,
    name: r.name,
    primaryColor: r.primaryColor,
    accentColor: r.accentColor,
    fontPairing: r.fontPairing,
    tagline: r.tagline ?? '',
    contactEmail: r.contactEmail ?? '',
    phone: r.phone ?? '',
    address: r.address ?? '',
    logoAssetId: r.logoAssetId ?? null,
    socials: r.socials && typeof r.socials === 'object' ? r.socials : {},
    updatedAt: r.updatedAt,
  };
}

function mapShare(row: any): PreviewShareDto {
  const r = fromRow<any>(row)!;
  return {
    id: r.id,
    token: r.token,
    templateId: r.templateId,
    templateSlug: r.templateSlug,
    templateName: r.templateName,
    title: r.title,
    config: r.config && typeof r.config === 'object' ? r.config : {},
    sections: Array.isArray(r.sections) ? r.sections : [],
    presetId: r.presetId ?? null,
    expiresAt: r.expiresAt,
    createdAt: r.createdAt,
    commentCount: r.commentCount !== undefined ? Number(r.commentCount) : undefined,
  };
}

export function studioRoutes(c: AppContext): Routes {
  const r = new Routes();

  // ---------- 1. Brand Kits ----------
  r.add({
    method: 'GET',
    path: '/studio/brand-kits',
    summary: 'List personal and team brand kits',
    tag: 'Studio',
    handler: ({ user }): BrandKitDto[] => {
      const rows = c.db.prepare(
        `SELECT * FROM brand_kits
         WHERE user_id = ? OR team_id IN (SELECT team_id FROM team_members WHERE user_id = ?)
         ORDER BY CASE WHEN team_id IS NULL THEN 0 ELSE 1 END, updated_at DESC`,
      ).all(user.id, user.id) as any[];
      return rows.map(mapBrandKit);
    },
  });

  r.add({
    method: 'PUT',
    path: '/studio/brand-kits',
    summary: 'Create or update a personal or team brand kit',
    tag: 'Studio',
    body: z.object({
      id: z.string().optional(),
      teamId: z.string().nullable().optional(),
      name: z.string().trim().min(1).max(80),
      primaryColor: hexColor.default('#A70B18'),
      accentColor: hexColor.default('#1F4FD8'),
      fontPairing: fontPairing.default('inter'),
      tagline: z.string().trim().max(180).default(''),
      contactEmail: z.string().trim().max(120).default(''),
      phone: z.string().trim().max(40).default(''),
      address: z.string().trim().max(240).default(''),
      logoAssetId: z.string().nullable().optional(),
      socials: z.record(z.string().max(200)).default({}),
    }),
    handler: ({ body, user, req }): BrandKitDto => {
      const teamId = body.teamId || null;
      if (teamId && !isTeamMember(c, teamId, user.id)) throw forbidden('You are not a member of that team.');
      const ts = now();
      const existing = body.id
        ? (c.db.prepare('SELECT * FROM brand_kits WHERE id = ?').get(body.id) as any)
        : teamId
          ? (c.db.prepare('SELECT * FROM brand_kits WHERE team_id = ? LIMIT 1').get(teamId) as any)
          : (c.db.prepare('SELECT * FROM brand_kits WHERE user_id = ? AND team_id IS NULL LIMIT 1').get(user.id) as any);

      if (existing) {
        if (existing.user_id !== user.id && (!existing.team_id || !isTeamMember(c, existing.team_id, user.id))) {
          throw forbidden('Cannot edit this brand kit.');
        }
        c.db.prepare(
          `UPDATE brand_kits SET name = ?, primary_color = ?, accent_color = ?, font_pairing = ?, tagline = ?,
           contact_email = ?, phone = ?, address = ?, logo_asset_id = ?, socials_json = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          body.name, body.primaryColor, body.accentColor, body.fontPairing, body.tagline,
          body.contactEmail, body.phone, body.address, body.logoAssetId ?? null, JSON.stringify(body.socials), ts, existing.id,
        );
        c.audit.record(user, req, { action: 'studio.brand_kit_updated', entityType: 'brand_kit', entityId: existing.id });
        return mapBrandKit(c.db.prepare('SELECT * FROM brand_kits WHERE id = ?').get(existing.id));
      }

      const id = newId('bkt');
      c.db.prepare(
        `INSERT INTO brand_kits (id, user_id, team_id, name, primary_color, accent_color, font_pairing, tagline, contact_email, phone, address, logo_asset_id, socials_json, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        id, user.id, teamId, body.name, body.primaryColor, body.accentColor, body.fontPairing, body.tagline,
        body.contactEmail, body.phone, body.address, body.logoAssetId ?? null, JSON.stringify(body.socials), ts,
      );
      c.audit.record(user, req, { action: 'studio.brand_kit_created', entityType: 'brand_kit', entityId: id });
      return mapBrandKit(c.db.prepare('SELECT * FROM brand_kits WHERE id = ?').get(id));
    },
  });

  r.add({
    method: 'DELETE',
    path: '/studio/brand-kits/:id',
    summary: 'Delete a brand kit',
    tag: 'Studio',
    params: z.object({ id: z.string() }),
    handler: ({ params, user }) => {
      const existing = c.db.prepare('SELECT * FROM brand_kits WHERE id = ?').get(params.id) as any;
      if (!existing) throw notFound('Brand kit');
      if (existing.user_id !== user.id) throw forbidden('Only the owner can delete this brand kit.');
      c.db.prepare('DELETE FROM brand_kits WHERE id = ?').run(params.id);
      return { ok: true as const };
    },
  });

  // ---------- 2. Customer Asset Upload (logo / cover images, strict magic-byte check) ----------
  r.add({
    method: 'POST',
    path: '/studio/assets',
    summary: 'Upload a brand logo or cover image (PNG/JPEG/WebP, max 1 MB)',
    tag: 'Studio',
    rateLimit: { max: 20, timeWindow: '1 minute' },
    body: z.object({ filename: z.string().trim().min(1).max(120), dataBase64: z.string().min(8).max(1_600_000) }),
    handler: ({ body, user }) => {
      const buf = Buffer.from(body.dataBase64, 'base64');
      if (buf.length === 0 || buf.length > 1024 * 1024) throw badRequest('Image must be between 1 byte and 1 MB.');
      const mime = sniffImageMime(buf);
      if (!mime) throw new HttpError(415, 'UNSUPPORTED_MEDIA', 'Only PNG, JPEG, and WebP images are supported.');
      const id = newId('ast');
      const sha256 = createHash('sha256').update(buf).digest('hex');
      c.db.prepare('INSERT INTO assets (id, filename, mime, size, sha256, data, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(id, body.filename.replace(/[^\w.-]/g, '_'), mime, buf.length, sha256, buf, user.id, now());
      return created({ id, url: `${c.env.API_URL}/api/v1/assets/${id}` });
    },
  });

  // ---------- 3. Favorite Collections (Folders) ----------
  r.add({
    method: 'GET',
    path: '/studio/collections',
    summary: 'List saved template collections/folders',
    tag: 'Studio',
    handler: ({ user }): FavoriteCollectionDto[] => {
      const cols = c.db.prepare('SELECT * FROM favorite_collections WHERE user_id = ? ORDER BY created_at ASC').all(user.id) as any[];
      const items = c.db.prepare(
        `SELECT i.collection_id, i.template_id FROM favorite_collection_items i
         JOIN favorite_collections fc ON fc.id = i.collection_id
         WHERE fc.user_id = ?`,
      ).all(user.id) as Array<{ collection_id: string; template_id: string }>;
      const byCol = new Map<string, string[]>();
      for (const it of items) {
        const list = byCol.get(it.collection_id) ?? [];
        list.push(it.template_id);
        byCol.set(it.collection_id, list);
      }
      return cols.map((col) => ({
        id: col.id,
        name: col.name,
        color: col.color,
        templateIds: byCol.get(col.id) ?? [],
        createdAt: col.created_at,
      }));
    },
  });

  r.add({
    method: 'POST',
    path: '/studio/collections',
    summary: 'Create a collection folder',
    tag: 'Studio',
    body: z.object({ name: z.string().trim().min(1).max(60), color: hexColor.default('#1F4FD8') }),
    handler: ({ body, user }) => {
      const count = (c.db.prepare('SELECT COUNT(*) n FROM favorite_collections WHERE user_id = ?').get(user.id) as { n: number }).n;
      if (count >= 30) throw badRequest('Maximum of 30 collections reached.');
      const id = newId('col');
      const ts = now();
      c.db.prepare('INSERT INTO favorite_collections (id, user_id, name, color, created_at) VALUES (?,?,?,?,?)').run(id, user.id, body.name, body.color, ts);
      return created({ id, name: body.name, color: body.color, templateIds: [], createdAt: ts });
    },
  });

  r.add({
    method: 'PATCH',
    path: '/studio/collections/:id',
    summary: 'Rename or recolor a collection folder',
    tag: 'Studio',
    params: z.object({ id: z.string() }),
    body: z.object({ name: z.string().trim().min(1).max(60).optional(), color: hexColor.optional() }),
    handler: ({ params, body, user }) => {
      const col = c.db.prepare('SELECT * FROM favorite_collections WHERE id = ? AND user_id = ?').get(params.id, user.id) as any;
      if (!col) throw notFound('Collection');
      const name = body.name ?? col.name;
      const color = body.color ?? col.color;
      c.db.prepare('UPDATE favorite_collections SET name = ?, color = ? WHERE id = ?').run(name, color, params.id);
      const ids = (c.db.prepare('SELECT template_id FROM favorite_collection_items WHERE collection_id = ?').all(params.id) as Array<{ template_id: string }>).map((r) => r.template_id);
      return { id: col.id, name, color, templateIds: ids, createdAt: col.created_at };
    },
  });

  r.add({
    method: 'DELETE',
    path: '/studio/collections/:id',
    summary: 'Delete a collection folder',
    tag: 'Studio',
    params: z.object({ id: z.string() }),
    handler: ({ params, user }) => {
      const res = c.db.prepare('DELETE FROM favorite_collections WHERE id = ? AND user_id = ?').run(params.id, user.id);
      if (res.changes === 0) throw notFound('Collection');
      return { ok: true as const };
    },
  });

  r.add({
    method: 'POST',
    path: '/studio/collections/:id/items',
    summary: 'Add a template to a collection folder',
    tag: 'Studio',
    params: z.object({ id: z.string() }),
    body: z.object({ templateId: z.string() }),
    handler: ({ params, body, user }) => {
      const col = c.db.prepare('SELECT id FROM favorite_collections WHERE id = ? AND user_id = ?').get(params.id, user.id);
      if (!col) throw notFound('Collection');
      const tpl = c.t.templates.get(body.templateId);
      if (!tpl || tpl.status !== 'published') throw notFound('Template');
      c.db.prepare('INSERT OR IGNORE INTO favorite_collection_items (collection_id, template_id, added_at) VALUES (?,?,?)').run(params.id, body.templateId, now());
      c.db.prepare('INSERT OR IGNORE INTO template_favorites (user_id, template_id, created_at) VALUES (?,?,?)').run(user.id, body.templateId, now());
      return { ok: true as const };
    },
  });

  r.add({
    method: 'DELETE',
    path: '/studio/collections/:id/items/:templateId',
    summary: 'Remove a template from a collection folder',
    tag: 'Studio',
    params: z.object({ id: z.string(), templateId: z.string() }),
    handler: ({ params, user }) => {
      const col = c.db.prepare('SELECT id FROM favorite_collections WHERE id = ? AND user_id = ?').get(params.id, user.id);
      if (!col) throw notFound('Collection');
      c.db.prepare('DELETE FROM favorite_collection_items WHERE collection_id = ? AND template_id = ?').run(params.id, params.templateId);
      return { ok: true as const };
    },
  });

  // ---------- 4. Project Version Snapshots ----------
  r.add({
    method: 'GET',
    path: '/projects/:id/snapshots',
    summary: 'List saved configuration snapshots for a project',
    tag: 'Studio',
    params: z.object({ id: z.string() }),
    handler: ({ params, user }): ProjectSnapshotDto[] => {
      if (!projectRole(c, params.id, user)) throw notFound('Project');
      const rows = c.db.prepare(
        `SELECT s.*, u.name AS created_by_name FROM project_snapshots s
         LEFT JOIN users u ON u.id = s.created_by
         WHERE s.project_id = ? ORDER BY s.created_at DESC LIMIT 30`,
      ).all(params.id) as any[];
      return fromRows(rows).map((s) => ({
        id: s.id,
        projectId: s.projectId,
        label: s.label,
        config: s.config && typeof s.config === 'object' ? s.config : {},
        createdByName: s.createdByName ?? null,
        createdAt: s.createdAt,
      }));
    },
  });

  r.add({
    method: 'POST',
    path: '/projects/:id/snapshots',
    summary: 'Save a named configuration snapshot',
    tag: 'Studio',
    params: z.object({ id: z.string() }),
    body: z.object({ label: z.string().trim().min(1).max(80).default('Saved snapshot') }),
    handler: ({ params, body, user }) => {
      const role = projectRole(c, params.id, user);
      if (!role || role === 'viewer') throw notFound('Project');
      const p = c.t.projects.get(params.id)!;
      const id = newId('snp');
      const ts = now();
      c.db.prepare('INSERT INTO project_snapshots (id, project_id, label, config_json, created_by, created_at) VALUES (?,?,?,?,?,?)')
        .run(id, p.id, body.label, JSON.stringify(p.config ?? {}), user.id, ts);
      return created({ id, projectId: p.id, label: body.label, config: p.config ?? {}, createdByName: user.name, createdAt: ts });
    },
  });

  r.add({
    method: 'POST',
    path: '/projects/:id/snapshots/:snapshotId/restore',
    summary: 'Restore a previous configuration snapshot (saving current state first)',
    tag: 'Studio',
    params: z.object({ id: z.string(), snapshotId: z.string() }),
    handler: ({ params, user, req }) => {
      const role = projectRole(c, params.id, user);
      if (!role || role === 'viewer') throw notFound('Project');
      const p = c.t.projects.get(params.id)!;
      const snap = c.db.prepare('SELECT * FROM project_snapshots WHERE id = ? AND project_id = ?').get(params.snapshotId, params.id) as any;
      if (!snap) throw notFound('Snapshot');
      const restored = fromRow<any>(snap)!.config ?? {};
      const ts = now();
      c.db.transaction(() => {
        c.db.prepare('INSERT INTO project_snapshots (id, project_id, label, config_json, created_by, created_at) VALUES (?,?,?,?,?,?)')
          .run(newId('snp'), p.id, `Before restore: ${snap.label}`.slice(0, 80), JSON.stringify(p.config ?? {}), user.id, ts);
        c.t.projects.update(p.id, { config: restored, updatedAt: ts, lastActivityAt: ts });
      })();
      c.audit.record(user, req, { action: 'project.snapshot_restored', entityType: 'project', entityId: p.id, meta: { snapshotId: snap.id } });
      return { ok: true as const, config: restored };
    },
  });

  // ---------- 5. Shareable Preview Links & Client Review Comments ----------
  r.add({
    method: 'GET',
    path: '/studio/previews',
    summary: 'List your shareable preview links',
    tag: 'Studio',
    handler: ({ user }): PreviewShareDto[] => {
      const rows = c.db.prepare(
        `SELECT ps.*, t.slug AS template_slug, t.name AS template_name,
          (SELECT COUNT(*) FROM preview_comments pc WHERE pc.share_id = ps.id) AS comment_count
         FROM preview_shares ps
         JOIN templates t ON t.id = ps.template_id
         WHERE ps.user_id = ? ORDER BY ps.created_at DESC LIMIT 30`,
      ).all(user.id) as any[];
      return rows.map(mapShare);
    },
  });

  r.add({
    method: 'POST',
    path: '/studio/previews',
    summary: 'Create an expiring read-only preview link for client review',
    tag: 'Studio',
    rateLimit: { max: 20, timeWindow: '1 minute' },
    body: z.object({
      templateId: z.string(),
      title: z.string().trim().min(1).max(100),
      config: z.record(configValue).default({}),
      sections: z.array(sectionSchema).max(12).default([]),
      presetId: z.string().max(40).nullable().optional(),
      expiresInDays: z.number().int().min(1).max(30).default(7),
    }),
    handler: ({ body, user }) => {
      const tpl = c.t.templates.get(body.templateId);
      if (!tpl || tpl.status !== 'published') throw notFound('Template');
      const id = newId('prv');
      const token = randomBytes(16).toString('base64url');
      const ts = now();
      const expiresAt = new Date(Date.now() + body.expiresInDays * 24 * 3600_000).toISOString();
      c.db.prepare(
        `INSERT INTO preview_shares (id, token, user_id, template_id, title, config_json, sections_json, preset_id, expires_at, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ).run(id, token, user.id, tpl.id, body.title, JSON.stringify(body.config), JSON.stringify(body.sections), body.presetId ?? null, expiresAt, ts);
      const row = c.db.prepare('SELECT ps.*, t.slug AS template_slug, t.name AS template_name FROM preview_shares ps JOIN templates t ON t.id = ps.template_id WHERE ps.id = ?').get(id);
      return created(mapShare(row));
    },
  });

  r.add({
    method: 'DELETE',
    path: '/studio/previews/:id',
    summary: 'Revoke a shareable preview link',
    tag: 'Studio',
    params: z.object({ id: z.string() }),
    handler: ({ params, user }) => {
      const res = c.db.prepare('DELETE FROM preview_shares WHERE id = ? AND user_id = ?').run(params.id, user.id);
      if (res.changes === 0) throw notFound('Preview share');
      return { ok: true as const };
    },
  });

  r.add({
    method: 'GET',
    path: '/studio/previews/public/:token',
    summary: 'View a shared read-only draft preview (public token)',
    tag: 'Studio',
    auth: 'public',
    params: z.object({ token: z.string().min(8).max(80) }),
    handler: ({ params }): PublicPreviewDto => {
      const row = c.db.prepare(
        `SELECT ps.*, t.slug AS template_slug, t.name AS template_name FROM preview_shares ps
         JOIN templates t ON t.id = ps.template_id
         WHERE ps.token = ?`,
      ).get(params.token) as any;
      if (!row || new Date(row.expires_at).getTime() < Date.now()) throw notFound('Preview link');
      const tpl = c.t.templates.get(row.template_id);
      if (!tpl) throw notFound('Template');
      const ver = tpl.currentVersionId ? c.t.versions.get(tpl.currentVersionId) : null;
      const comments = c.db.prepare('SELECT * FROM preview_comments WHERE share_id = ? ORDER BY created_at ASC LIMIT 200').all(row.id) as any[];
      return {
        share: mapShare(row),
        template: {
          id: tpl.id,
          slug: tpl.slug,
          name: tpl.name,
          summary: tpl.summary,
          category: tpl.category,
          thumbnailStyle: tpl.thumbnailStyle,
          thumbnailAssetId: tpl.thumbnailAssetId ?? null,
          accent: tpl.accent,
          version: ver?.version ?? null,
          technologies: tpl.technologies ?? [],
          features: tpl.features ?? [],
        },
        comments: comments.map((cm): PreviewCommentDto => ({
          id: cm.id,
          shareId: cm.share_id,
          authorName: cm.author_name,
          body: cm.body,
          pinX: cm.pin_x,
          pinY: cm.pin_y,
          resolved: !!cm.resolved,
          createdAt: cm.created_at,
        })),
      };
    },
  });

  r.add({
    method: 'POST',
    path: '/studio/previews/public/:token/comments',
    summary: 'Leave a pinned feedback comment on a shared preview',
    tag: 'Studio',
    auth: 'public',
    rateLimit: { max: 20, timeWindow: '1 minute' },
    params: z.object({ token: z.string().min(8).max(80) }),
    body: z.object({
      authorName: z.string().trim().min(1).max(60),
      body: z.string().trim().min(1).max(600),
      pinX: z.number().min(0).max(100).nullable().optional(),
      pinY: z.number().min(0).max(100).nullable().optional(),
    }),
    handler: async ({ params, body }) => {
      const share = c.db.prepare('SELECT * FROM preview_shares WHERE token = ?').get(params.token) as any;
      if (!share || new Date(share.expires_at).getTime() < Date.now()) throw notFound('Preview link');
      const id = newId('pcm');
      const ts = now();
      c.db.prepare('INSERT INTO preview_comments (id, share_id, author_name, body, pin_x, pin_y, resolved, created_at) VALUES (?,?,?,?,?,?,0,?)')
        .run(id, share.id, body.authorName, body.body, body.pinX ?? null, body.pinY ?? null, ts);
      await c.notify.notify(share.user_id, {
        type: 'preview_comment',
        title: `New preview comment from ${body.authorName}`,
        body: body.body.slice(0, 140),
        link: `/preview/${share.token}`,
      });
      return created({ id, shareId: share.id, authorName: body.authorName, body: body.body, pinX: body.pinX ?? null, pinY: body.pinY ?? null, resolved: false, createdAt: ts });
    },
  });

  r.add({
    method: 'PATCH',
    path: '/studio/previews/:id/comments/:commentId',
    summary: 'Mark a preview comment resolved or unresolved',
    tag: 'Studio',
    params: z.object({ id: z.string(), commentId: z.string() }),
    body: z.object({ resolved: z.boolean() }),
    handler: ({ params, body, user }) => {
      const share = c.db.prepare('SELECT id FROM preview_shares WHERE id = ? AND user_id = ?').get(params.id, user.id);
      if (!share) throw notFound('Preview share');
      const res = c.db.prepare('UPDATE preview_comments SET resolved = ? WHERE id = ? AND share_id = ?').run(body.resolved ? 1 : 0, params.commentId, params.id);
      if (res.changes === 0) throw notFound('Comment');
      return { ok: true as const };
    },
  });

  return r;
}
