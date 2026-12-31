import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { hashToken } from '@solucien/auth/server';
import { fromRows, now } from '@solucien/database';
import { newId, slugify } from '@solucien/utils';
import type { FunnelAnalytics, ReferralSummary } from '@solucien/types';
import { Routes, badRequest, conflict, forbidden, notFound, created, pageQuery, offset, paged } from '../http';
import type { AppContext } from '../context';
import { dispatchUserWebhook, encryptString, isSafeWebhookUrl } from '../services/webhooks';

export function ensureReferralCode(c: AppContext, userId: string): string {
  const row = c.db.prepare('SELECT referral_code FROM users WHERE id = ?').get(userId) as { referral_code: string | null } | undefined;
  if (row?.referral_code) return row.referral_code;
  const code = `SOL-${randomBytes(3).toString('hex').toUpperCase()}`;
  c.db.prepare('UPDATE users SET referral_code = ? WHERE id = ?').run(code, userId);
  return code;
}

export function grantReferralRewardIfPending(c: AppContext, buyerUserId: string, orderId: string, currency: string) {
  const ref = c.db.prepare("SELECT * FROM referrals WHERE referred_user_id = ? AND status = 'pending'").get(buyerUserId) as any;
  if (!ref) return;
  const rewardMinor = currency === 'ZAR' ? 15000 : 1000; // R150 / $10 store credit
  let v = c.db.prepare("SELECT id FROM vouchers WHERE owner_id = ? AND kind = 'credit' AND currency = ? AND status != 'disabled' LIMIT 1").get(ref.referrer_id, currency) as { id: string } | undefined;
  if (!v) {
    v = { id: newId('vch') };
    c.t.vouchers.insert({ id: v.id, code: `CR-${randomBytes(5).toString('hex').toUpperCase()}`, kind: 'credit', currency, initialMinor: 0, balanceMinor: 0, ownerId: ref.referrer_id, status: 'active', createdAt: now() });
  }
  c.db.prepare("UPDATE vouchers SET balance_minor = balance_minor + ?, initial_minor = initial_minor + ?, status = 'active' WHERE id = ?").run(rewardMinor, rewardMinor, v.id);
  c.t.voucherLedger.insert({ id: newId('vle'), voucherId: v.id, deltaMinor: rewardMinor, kind: 'topup', orderId, note: 'Referral reward', createdAt: now() });
  c.db.prepare("UPDATE referrals SET status = 'rewarded', reward_minor = ?, currency = ?, order_id = ?, rewarded_at = ? WHERE id = ?").run(rewardMinor, currency, orderId, now(), ref.id);
}

export function growthRoutes(c: AppContext): Routes {
  const r = new Routes();
  const id = z.object({ id: z.string() });

  // ========== 8. Subscriptions & Team Workspaces ==========
  r.add({
    method: 'GET', path: '/plans', summary: 'Active subscription plans', tag: 'Subscriptions', auth: 'public',
    handler: () => fromRows(c.db.prepare('SELECT * FROM subscription_plans WHERE active = 1 ORDER BY price_minor ASC').all()),
  });

  r.add({
    method: 'GET', path: '/subscriptions', summary: 'My active and past subscriptions', tag: 'Subscriptions',
    handler: ({ user }) => fromRows(c.db.prepare(`
      SELECT s.*, p.name AS plan_name FROM subscriptions s
      JOIN subscription_plans p ON p.id = s.plan_id
      WHERE s.user_id = ? ORDER BY s.created_at DESC
    `).all(user.id)),
  });

  r.add({
    method: 'POST', path: '/subscriptions', summary: 'Subscribe to an all-templates or team plan', tag: 'Subscriptions',
    body: z.object({ planId: z.string(), teamId: z.string().optional(), seatCount: z.number().int().min(1).max(200).default(1) }),
    handler: ({ user, body, req }) => {
      const plan = fromRows(c.db.prepare('SELECT * FROM subscription_plans WHERE id = ? AND active = 1').all(body.planId))[0] as any;
      if (!plan) throw notFound('Subscription plan');
      if (body.teamId) {
        const tm = c.db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(body.teamId, user.id) as { role: string } | undefined;
        if (!tm || !['owner', 'admin'].includes(tm.role)) throw forbidden('Only a team owner or admin can manage billing.');
      }
      const seats = Math.max(plan.includedSeats ?? 1, body.seatCount);
      const start = new Date();
      const end = new Date(start.getTime() + (plan.interval === 'year' ? 365 : 30) * 86400_000);
      const sid = newId('sub');
      c.db.transaction(() => {
        c.db.prepare(`INSERT INTO subscriptions (id, user_id, team_id, plan_id, status, seat_count, current_period_start, current_period_end, cancel_at_period_end, provider, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,0,?,?,?)`)
          .run(sid, user.id, body.teamId ?? null, plan.id, 'active', seats, start.toISOString(), end.toISOString(), c.settings.payments().providers.some((p) => p.id === 'sandbox' && p.enabled) ? 'sandbox' : 'paystack', now(), now());
        if (body.teamId) c.db.prepare('UPDATE teams SET max_seats = ?, updated_at = ? WHERE id = ?').run(seats, now(), body.teamId);
      })();
      c.audit.record(user, req, { action: 'subscription.created', entityType: 'subscription', entityId: sid, after: { plan: plan.slug, seats } });
      return created(fromRows(c.db.prepare('SELECT s.*, p.name AS plan_name FROM subscriptions s JOIN subscription_plans p ON p.id = s.plan_id WHERE s.id = ?').all(sid))[0]);
    },
  });

  r.add({
    method: 'POST', path: '/subscriptions/:id/cancel', summary: 'Cancel subscription at period end', tag: 'Subscriptions', params: id,
    handler: ({ user, params, req }) => {
      const sub = fromRows(c.db.prepare('SELECT * FROM subscriptions WHERE id = ? AND user_id = ?').all(params.id, user.id))[0] as any;
      if (!sub) throw notFound('Subscription');
      c.db.prepare('UPDATE subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE id = ?').run(now(), sub.id);
      c.audit.record(user, req, { action: 'subscription.cancelled', entityType: 'subscription', entityId: sub.id });
      return fromRows(c.db.prepare('SELECT s.*, p.name AS plan_name FROM subscriptions s JOIN subscription_plans p ON p.id = s.plan_id WHERE s.id = ?').all(sub.id))[0];
    },
  });

  r.add({
    method: 'GET', path: '/teams', summary: 'Team workspaces I belong to', tag: 'Teams',
    handler: ({ user }) => fromRows(c.db.prepare(`
      SELECT t.*, m.role AS my_role, (SELECT COUNT(*) FROM team_members tm WHERE tm.team_id = t.id) AS member_count
      FROM teams t JOIN team_members m ON m.team_id = t.id WHERE m.user_id = ? ORDER BY t.created_at DESC
    `).all(user.id)),
  });

  r.add({
    method: 'POST', path: '/teams', summary: 'Create a team workspace', tag: 'Teams',
    body: z.object({ name: z.string().trim().min(2).max(60) }),
    handler: ({ user, body, req }) => {
      const tid = newId('tm');
      let slug = slugify(body.name, 40);
      for (let i = 2; c.db.prepare('SELECT 1 FROM teams WHERE slug = ?').get(slug); i++) slug = `${slugify(body.name, 36)}-${i}`;
      const ts = now();
      c.db.transaction(() => {
        c.db.prepare('INSERT INTO teams (id, name, slug, owner_id, max_seats, created_at, updated_at) VALUES (?,?,?,?,5,?,?)').run(tid, body.name, slug, user.id, ts, ts);
        c.db.prepare("INSERT INTO team_members (team_id, user_id, role, added_at) VALUES (?,?,'owner',?)").run(tid, user.id, ts);
      })();
      c.audit.record(user, req, { action: 'team.created', entityType: 'team', entityId: tid, after: { name: body.name } });
      return created({ id: tid, name: body.name, slug, ownerId: user.id, maxSeats: 5, myRole: 'owner', memberCount: 1, createdAt: ts });
    },
  });

  r.add({
    method: 'GET', path: '/teams/:id', summary: 'Team workspace details and members', tag: 'Teams', params: id,
    handler: ({ user, params }) => {
      const team = fromRows(c.db.prepare(`SELECT t.*, m.role AS my_role FROM teams t JOIN team_members m ON m.team_id = t.id WHERE t.id = ? AND m.user_id = ?`).all(params.id, user.id))[0] as any;
      if (!team) throw notFound('Team');
      const members = fromRows(c.db.prepare('SELECT tm.user_id, tm.role, tm.added_at, u.email, u.name FROM team_members tm JOIN users u ON u.id = tm.user_id WHERE tm.team_id = ?').all(team.id));
      return { ...team, memberCount: members.length, members };
    },
  });

  r.add({
    method: 'POST', path: '/teams/:id/members', summary: 'Add a member to a team workspace', tag: 'Teams', params: id,
    body: z.object({ email: z.string().trim().toLowerCase().email(), role: z.enum(['admin', 'member']).default('member') }),
    handler: ({ user, params, body, req }) => {
      const team = fromRows(c.db.prepare('SELECT * FROM teams WHERE id = ?').all(params.id))[0] as any;
      const myRole = (c.db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(params.id, user.id) as { role: string } | undefined)?.role;
      if (!team || !myRole) throw notFound('Team');
      if (!['owner', 'admin'].includes(myRole)) throw forbidden('Only team owners or admins can add members.');
      const count = (c.db.prepare('SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?').get(team.id) as { n: number }).n;
      if (count >= team.maxSeats) throw conflict(`Seat limit reached (${team.maxSeats}). Upgrade your plan to add more members.`);
      const target = c.t.users.find({ email: body.email });
      if (!target || target.status !== 'active') throw notFound('Active user with that email');
      c.db.prepare('INSERT INTO team_members (team_id, user_id, role, added_at) VALUES (?,?,?,?) ON CONFLICT(team_id, user_id) DO UPDATE SET role = excluded.role').run(team.id, target.id, body.role, now());
      c.audit.record(user, req, { action: 'team.member_added', entityType: 'team', entityId: team.id, after: { userId: target.id, role: body.role } });
      return { ok: true };
    },
  });

  r.add({
    method: 'DELETE', path: '/teams/:id/members/:userId', summary: 'Remove a team member', tag: 'Teams',
    params: z.object({ id: z.string(), userId: z.string() }),
    handler: ({ user, params, req }) => {
      const myRole = (c.db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(params.id, user.id) as { role: string } | undefined)?.role;
      if (!myRole) throw notFound('Team');
      if (!['owner', 'admin'].includes(myRole) && params.userId !== user.id) throw forbidden('Insufficient team permissions.');
      const targetRole = (c.db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(params.id, params.userId) as { role: string } | undefined)?.role;
      if (targetRole === 'owner') throw badRequest('The team owner cannot be removed.');
      c.db.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').run(params.id, params.userId);
      c.audit.record(user, req, { action: 'team.member_removed', entityType: 'team', entityId: params.id, after: { userId: params.userId } });
      return { ok: true };
    },
  });

  r.add({
    method: 'GET', path: '/admin/subscriptions', summary: 'List subscriptions (admin)', tag: 'Admin · Subscriptions',
    auth: { permission: 'subscription.view' },
    handler: () => fromRows(c.db.prepare('SELECT s.*, p.name AS plan_name, u.email AS user_email FROM subscriptions s JOIN subscription_plans p ON p.id = s.plan_id JOIN users u ON u.id = s.user_id ORDER BY s.created_at DESC LIMIT 200').all()),
  });

  // ========== 9. Funnel Analytics & 4. Monitoring ==========
  r.add({
    method: 'POST', path: '/analytics/event', summary: 'Record an anonymous funnel event', tag: 'Analytics',
    auth: 'optional', rateLimit: { max: 60, timeWindow: '1 minute' },
    body: z.object({ eventType: z.enum(['template.view', 'checkout.start', 'demo.open']), templateId: z.string().max(64).optional(), sessionKey: z.string().max(80).optional() }),
    handler: ({ body, user }) => {
      c.db.prepare('INSERT INTO analytics_events (id, event_type, template_id, user_id, session_key, created_at) VALUES (?,?,?,?,?,?)')
        .run(newId('evt'), body.eventType, body.templateId ?? null, user?.id ?? null, body.sessionKey ?? null, now());
      return { ok: true };
    },
  });

  r.add({
    method: 'GET', path: '/admin/analytics/funnel', summary: 'Conversion funnel: views → starts → ready', tag: 'Admin · Dashboard',
    auth: { permission: 'dashboard.view' },
    handler: (): FunnelAnalytics => {
      const viewsBy = new Map((c.db.prepare("SELECT template_id, COUNT(*) AS n FROM analytics_events WHERE event_type = 'template.view' AND template_id IS NOT NULL GROUP BY template_id").all() as Array<{ template_id: string; n: number }>).map((x) => [x.template_id, x.n]));
      const startsBy = new Map((c.db.prepare("SELECT template_id, COUNT(*) AS n FROM projects GROUP BY template_id").all() as Array<{ template_id: string; n: number }>).map((x) => [x.template_id, x.n]));
      const readyBy = new Map((c.db.prepare("SELECT template_id, COUNT(*) AS n FROM projects WHERE status = 'ready' GROUP BY template_id").all() as Array<{ template_id: string; n: number }>).map((x) => [x.template_id, x.n]));
      const failedBy = new Map((c.db.prepare("SELECT template_id, COUNT(*) AS n FROM projects WHERE status = 'failed' GROUP BY template_id").all() as Array<{ template_id: string; n: number }>).map((x) => [x.template_id, x.n]));
      const templates = c.db.prepare('SELECT id, name, slug FROM templates ORDER BY name').all() as Array<{ id: string; name: string; slug: string }>;
      const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
      const byTemplate = templates.map((t) => {
        const views = viewsBy.get(t.id) ?? 0; const starts = startsBy.get(t.id) ?? 0; const ready = readyBy.get(t.id) ?? 0; const failed = failedBy.get(t.id) ?? 0;
        return { templateId: t.id, name: t.name, slug: t.slug, views, starts, ready, failed, startRate: pct(starts, views), completionRate: pct(ready, starts) };
      }).filter((x) => x.views > 0 || x.starts > 0).sort((a, b) => b.starts - a.starts || b.views - a.views);
      const views = [...viewsBy.values()].reduce((a, b) => a + b, 0);
      const starts = [...startsBy.values()].reduce((a, b) => a + b, 0);
      const ready = [...readyBy.values()].reduce((a, b) => a + b, 0);
      const failed = [...failedBy.values()].reduce((a, b) => a + b, 0);
      return { totals: { views, starts, ready, failed, startRate: pct(starts, views), completionRate: pct(ready, starts) }, byTemplate };
    },
  });

  r.add({
    method: 'GET', path: '/admin/monitoring', summary: 'Error log and latency percentiles', tag: 'Admin · Monitoring',
    auth: { permission: 'dashboard.view' },
    handler: () => c.telemetry.snapshot(40),
  });

  // ========== 10. Ratings, Reviews & Favourites ==========
  r.add({
    method: 'GET', path: '/templates/:slug/reviews', summary: 'Customer reviews and average rating', tag: 'Catalogue', auth: 'public',
    params: z.object({ slug: z.string() }),
    handler: ({ params }) => {
      const tpl = c.t.templates.find({ slug: params.slug }); if (!tpl) throw notFound('Template');
      const items = fromRows(c.db.prepare('SELECT r.*, u.name AS author_name FROM template_public_reviews r JOIN users u ON u.id = r.user_id WHERE r.template_id = ? ORDER BY r.created_at DESC LIMIT 50').all(tpl.id)) as any[];
      const avg = items.length ? Math.round((items.reduce((s, x) => s + Number(x.rating), 0) / items.length) * 10) / 10 : null;
      return { average: avg, count: items.length, items };
    },
  });

  r.add({
    method: 'POST', path: '/templates/:slug/reviews', summary: 'Create or update your review for a template', tag: 'Catalogue',
    params: z.object({ slug: z.string() }),
    body: z.object({ rating: z.number().int().min(1).max(5), title: z.string().trim().max(120).default(''), body: z.string().trim().max(2000).default('') }),
    handler: ({ params, body, user }) => {
      const tpl = c.t.templates.find({ slug: params.slug }); if (!tpl || tpl.status !== 'published') throw notFound('Template');
      const ts = now();
      c.db.prepare(`INSERT INTO template_public_reviews (id, template_id, user_id, rating, title, body, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(template_id, user_id) DO UPDATE SET rating = excluded.rating, title = excluded.title, body = excluded.body, updated_at = excluded.updated_at`)
        .run(newId('tpr'), tpl.id, user.id, body.rating, body.title, body.body, ts, ts);
      return fromRows(c.db.prepare('SELECT r.*, u.name AS author_name FROM template_public_reviews r JOIN users u ON u.id = r.user_id WHERE r.template_id = ? AND r.user_id = ?').all(tpl.id, user.id))[0];
    },
  });

  r.add({
    method: 'GET', path: '/favorites', summary: 'My favourite templates', tag: 'Catalogue',
    handler: ({ user }) => (c.db.prepare('SELECT template_id FROM template_favorites WHERE user_id = ? ORDER BY created_at DESC').all(user.id) as Array<{ template_id: string }>).map((x) => x.template_id),
  });

  r.add({
    method: 'POST', path: '/templates/:slug/favorite', summary: 'Toggle a template favourite', tag: 'Catalogue',
    params: z.object({ slug: z.string() }),
    handler: ({ params, user }) => {
      const tpl = c.t.templates.find({ slug: params.slug }); if (!tpl) throw notFound('Template');
      const existing = c.db.prepare('SELECT 1 FROM template_favorites WHERE user_id = ? AND template_id = ?').get(user.id, tpl.id);
      if (existing) { c.db.prepare('DELETE FROM template_favorites WHERE user_id = ? AND template_id = ?').run(user.id, tpl.id); return { favorited: false }; }
      c.db.prepare('INSERT INTO template_favorites (user_id, template_id, created_at) VALUES (?,?,?)').run(user.id, tpl.id, now());
      return { favorited: true };
    },
  });

  // ========== 11. Sales Leads Pipeline ==========
  r.add({
    method: 'POST', path: '/leads', summary: 'Submit a sales enquiry for a Contact Sales template', tag: 'Leads',
    auth: 'public', rateLimit: { max: 10, timeWindow: '1 minute' },
    body: z.object({ templateId: z.string().optional(), name: z.string().trim().min(2).max(100), email: z.string().trim().toLowerCase().email(), company: z.string().trim().max(120).default(''), phone: z.string().trim().max(40).default(''), message: z.string().trim().max(2000).default('') }),
    handler: ({ body }) => {
      const lid = newId('ld'); const ts = now();
      c.db.prepare('INSERT INTO sales_leads (id, template_id, name, email, company, phone, message, status, currency, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(lid, body.templateId ?? null, body.name, body.email, body.company, body.phone, body.message, 'new', c.settings.regional().defaultCurrency, '', ts, ts);
      return created({ id: lid, status: 'new', createdAt: ts });
    },
  });

  r.add({
    method: 'GET', path: '/admin/leads', summary: 'Sales leads pipeline', tag: 'Admin · Leads',
    auth: { permission: 'lead.view' }, query: z.object({ status: z.string().optional() }),
    handler: ({ query }) => fromRows(c.db.prepare(`SELECT l.*, t.name AS template_name FROM sales_leads l LEFT JOIN templates t ON t.id = l.template_id ${query.status ? 'WHERE l.status = ?' : ''} ORDER BY l.created_at DESC LIMIT 200`).all(...(query.status ? [query.status] : []))),
  });

  r.add({
    method: 'PATCH', path: '/admin/leads/:id', summary: 'Update lead status, quote, and follow-up', tag: 'Admin · Leads',
    auth: { permission: 'lead.manage' }, params: id,
    body: z.object({ status: z.enum(['new', 'contacted', 'quoted', 'won', 'lost']).optional(), quotedAmountMinor: z.number().int().min(0).max(1_000_000_000).nullable().optional(), currency: z.string().length(3).optional(), followUpAt: z.string().nullable().optional(), notes: z.string().max(4000).optional() }),
    handler: ({ params, body, user, req }) => {
      const cur = c.db.prepare('SELECT id FROM sales_leads WHERE id = ?').get(params.id); if (!cur) throw notFound('Lead');
      const sets: string[] = []; const vals: unknown[] = [];
      for (const [k, col] of [['status', 'status'], ['quotedAmountMinor', 'quoted_amount_minor'], ['currency', 'currency'], ['followUpAt', 'follow_up_at'], ['notes', 'notes']] as const) {
        if ((body as any)[k] !== undefined) { sets.push(`${col} = ?`); vals.push((body as any)[k]); }
      }
      sets.push('assigned_to = ?', 'updated_at = ?'); vals.push(user.id, now(), params.id);
      c.db.prepare(`UPDATE sales_leads SET ${sets.join(', ')} WHERE id = ?`).run(...(vals as any[]));
      c.audit.record(user, req, { action: 'lead.updated', entityType: 'lead', entityId: params.id, after: body });
      return fromRows(c.db.prepare('SELECT l.*, t.name AS template_name FROM sales_leads l LEFT JOIN templates t ON t.id = l.template_id WHERE l.id = ?').all(params.id))[0];
    },
  });

  // ========== 12. Referral Codes ==========
  r.add({
    method: 'GET', path: '/referrals/me', summary: 'My referral code and earned rewards', tag: 'Referrals',
    handler: ({ user }): ReferralSummary => {
      const code = ensureReferralCode(c, user.id);
      const rows = fromRows(c.db.prepare('SELECT id, status, reward_minor, currency, created_at, rewarded_at FROM referrals WHERE referrer_id = ? ORDER BY created_at DESC').all(user.id)) as any[];
      const rewarded = rows.filter((x) => x.status === 'rewarded');
      return {
        code,
        totalInvited: rows.length,
        rewardedCount: rewarded.length,
        earnedMinor: rewarded.reduce((s, x) => s + Number(x.rewardMinor ?? 0), 0),
        currency: rewarded[0]?.currency ?? c.settings.regional().defaultCurrency,
        referrals: rows,
      };
    },
  });

  // ========== 15. Support Tickets, Help Centre & In-App Announcements ==========
  r.add({
    method: 'GET', path: '/help/articles', summary: 'Published help centre articles', tag: 'Support', auth: 'public',
    handler: () => fromRows(c.db.prepare('SELECT * FROM help_articles WHERE published = 1 ORDER BY sort_order ASC, title ASC').all()),
  });

  r.add({
    method: 'POST', path: '/admin/help/articles', summary: 'Create help centre article', tag: 'Admin · Support',
    auth: { permission: 'support.manage' },
    body: z.object({ title: z.string().trim().min(3).max(120), category: z.string().trim().min(2).max(40).default('General'), body: z.string().min(10).max(20000), published: z.boolean().default(true), sortOrder: z.number().int().min(0).max(999).default(10) }),
    handler: ({ body, user }) => {
      const aid = newId('hlp'); let slug = slugify(body.title, 60);
      for (let i = 2; c.db.prepare('SELECT 1 FROM help_articles WHERE slug = ?').get(slug); i++) slug = `${slugify(body.title, 56)}-${i}`;
      const ts = now();
      c.db.prepare('INSERT INTO help_articles (id, slug, title, category, body, published, sort_order, updated_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(aid, slug, body.title, body.category, body.body, body.published ? 1 : 0, body.sortOrder, user.id, ts, ts);
      return created(fromRows(c.db.prepare('SELECT * FROM help_articles WHERE id = ?').all(aid))[0]);
    },
  });

  r.add({
    method: 'GET', path: '/admin/help/articles', summary: 'List all help articles including drafts', tag: 'Admin · Support',
    auth: { permission: 'support.view' },
    handler: () => fromRows(c.db.prepare('SELECT * FROM help_articles ORDER BY sort_order ASC, updated_at DESC').all()).map((x: any) => ({ ...x, published: !!x.published })),
  });

  r.add({
    method: 'PATCH', path: '/admin/help/articles/:id', summary: 'Edit or publish/unpublish a help article', tag: 'Admin · Support',
    auth: { permission: 'support.manage' }, params: id,
    body: z.object({ title: z.string().trim().min(3).max(120).optional(), category: z.string().trim().min(2).max(40).optional(), body: z.string().min(10).max(20000).optional(), published: z.boolean().optional(), sortOrder: z.number().int().min(0).max(999).optional() }),
    handler: ({ params, body, user, req }) => {
      if (!c.db.prepare('SELECT 1 FROM help_articles WHERE id = ?').get(params.id)) throw notFound('Help article');
      const sets: string[] = []; const vals: unknown[] = [];
      for (const [k, col] of [['title', 'title'], ['category', 'category'], ['body', 'body'], ['sortOrder', 'sort_order']] as const) {
        if ((body as any)[k] !== undefined) { sets.push(`${col} = ?`); vals.push((body as any)[k]); }
      }
      if (body.published !== undefined) { sets.push('published = ?'); vals.push(body.published ? 1 : 0); }
      sets.push('updated_by = ?', 'updated_at = ?'); vals.push(user.id, now(), params.id);
      c.db.prepare(`UPDATE help_articles SET ${sets.join(', ')} WHERE id = ?`).run(...(vals as any[]));
      c.audit.record(user, req, { action: 'help_article.updated', entityType: 'help_article', entityId: params.id, after: body });
      const row = fromRows(c.db.prepare('SELECT * FROM help_articles WHERE id = ?').all(params.id))[0] as any;
      return { ...row, published: !!row.published };
    },
  });

  r.add({
    method: 'DELETE', path: '/admin/help/articles/:id', summary: 'Delete a help article', tag: 'Admin · Support',
    auth: { permission: 'support.manage' }, params: id,
    handler: ({ params, user, req }) => {
      const res = c.db.prepare('DELETE FROM help_articles WHERE id = ?').run(params.id);
      if (!res.changes) throw notFound('Help article');
      c.audit.record(user, req, { action: 'help_article.deleted', entityType: 'help_article', entityId: params.id });
      return { ok: true };
    },
  });

  r.add({
    method: 'GET', path: '/support/tickets', summary: 'My support tickets', tag: 'Support',
    handler: ({ user }) => fromRows(c.db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY updated_at DESC').all(user.id)),
  });

  r.add({
    method: 'POST', path: '/support/tickets', summary: 'Open a support ticket', tag: 'Support',
    body: z.object({ subject: z.string().trim().min(3).max(140), category: z.string().trim().max(40).default('general'), priority: z.enum(['low', 'normal', 'high']).default('normal'), message: z.string().trim().min(5).max(4000) }),
    handler: ({ user, body, req }) => {
      const tid = newId('tkt'); const ts = now();
      c.db.transaction(() => {
        c.db.prepare('INSERT INTO support_tickets (id, user_id, subject, category, priority, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)').run(tid, user.id, body.subject, body.category, body.priority, 'open', ts, ts);
        c.db.prepare('INSERT INTO ticket_messages (id, ticket_id, author_id, is_staff, body, created_at) VALUES (?,?,?,0,?,?)').run(newId('msg'), tid, user.id, body.message, ts);
      })();
      c.audit.record(user, req, { action: 'ticket.created', entityType: 'ticket', entityId: tid, after: { subject: body.subject } });
      return created(fromRows(c.db.prepare('SELECT * FROM support_tickets WHERE id = ?').all(tid))[0]);
    },
  });

  r.add({
    method: 'GET', path: '/support/tickets/:id', summary: 'Get ticket details and messages', tag: 'Support', params: id,
    handler: ({ user, params }) => {
      const tkt = fromRows(c.db.prepare('SELECT * FROM support_tickets WHERE id = ?').all(params.id))[0] as any;
      if (!tkt || (tkt.userId !== user.id && !user.permissions.includes('support.view') && !user.permissions.includes('*'))) throw notFound('Ticket');
      const messages = fromRows(c.db.prepare('SELECT m.*, u.name AS author_name FROM ticket_messages m JOIN users u ON u.id = m.author_id WHERE m.ticket_id = ? ORDER BY m.created_at ASC').all(tkt.id));
      return { ...tkt, messages };
    },
  });

  r.add({
    method: 'POST', path: '/support/tickets/:id/messages', summary: 'Reply to a support ticket', tag: 'Support', params: id,
    body: z.object({ body: z.string().trim().min(1).max(4000) }),
    handler: ({ user, params, body }) => {
      const tkt = fromRows(c.db.prepare('SELECT * FROM support_tickets WHERE id = ?').all(params.id))[0] as any;
      const isStaff = user.permissions.includes('support.manage') || user.permissions.includes('*');
      if (!tkt || (tkt.userId !== user.id && !isStaff)) throw notFound('Ticket');
      const ts = now();
      c.db.prepare('INSERT INTO ticket_messages (id, ticket_id, author_id, is_staff, body, created_at) VALUES (?,?,?,?,?,?)').run(newId('msg'), tkt.id, user.id, isStaff ? 1 : 0, body.body, ts);
      c.db.prepare('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?').run(isStaff ? 'pending' : 'open', ts, tkt.id);
      return { ok: true };
    },
  });

  r.add({
    method: 'GET', path: '/admin/support/tickets', summary: 'All support tickets (admin)', tag: 'Admin · Support',
    auth: { permission: 'support.view' }, query: pageQuery.extend({ status: z.string().optional() }),
    handler: ({ query: q }) => {
      const w = q.status ? 'WHERE t.status = ?' : ''; const args = q.status ? [q.status] : [];
      const total = (c.db.prepare(`SELECT COUNT(*) AS n FROM support_tickets t ${w}`).get(...args) as { n: number }).n;
      const rows = fromRows(c.db.prepare(`SELECT t.*, u.email AS user_email, u.name AS user_name FROM support_tickets t JOIN users u ON u.id = t.user_id ${w} ORDER BY t.updated_at DESC LIMIT ? OFFSET ?`).all(...args, q.pageSize, offset(q)));
      return paged(rows, q.page, q.pageSize, total);
    },
  });

  r.add({
    method: 'PATCH', path: '/admin/support/tickets/:id', summary: 'Update ticket status or priority', tag: 'Admin · Support',
    auth: { permission: 'support.manage' }, params: id,
    body: z.object({ status: z.enum(['open', 'pending', 'resolved', 'closed']).optional(), priority: z.enum(['low', 'normal', 'high']).optional() }),
    handler: ({ params, body, user, req }) => {
      if (!c.db.prepare('SELECT 1 FROM support_tickets WHERE id = ?').get(params.id)) throw notFound('Ticket');
      if (body.status) c.db.prepare('UPDATE support_tickets SET status = ?, assigned_to = ?, updated_at = ? WHERE id = ?').run(body.status, user.id, now(), params.id);
      if (body.priority) c.db.prepare('UPDATE support_tickets SET priority = ?, updated_at = ? WHERE id = ?').run(body.priority, now(), params.id);
      c.audit.record(user, req, { action: 'ticket.updated', entityType: 'ticket', entityId: params.id, after: body });
      return fromRows(c.db.prepare('SELECT * FROM support_tickets WHERE id = ?').all(params.id))[0];
    },
  });

  r.add({
    method: 'GET', path: '/announcements', summary: 'Active in-app announcements', tag: 'Announcements', auth: 'optional',
    handler: ({ user }) => {
      const ts = now();
      const rows = fromRows(c.db.prepare(`SELECT * FROM announcements WHERE active = 1 AND (starts_at IS NULL OR starts_at <= ?) AND (expires_at IS NULL OR expires_at >= ?) ORDER BY created_at DESC LIMIT 5`).all(ts, ts)) as any[];
      const dismissed = user ? new Set((c.db.prepare('SELECT announcement_id FROM announcement_dismissals WHERE user_id = ?').all(user.id) as Array<{ announcement_id: string }>).map((x) => x.announcement_id)) : new Set<string>();
      const isStaff = !!user && (user.permissions.includes('admin.access') || user.permissions.includes('*'));
      return rows.filter((a) => !dismissed.has(a.id) && (a.audience === 'all' || (a.audience === 'staff' && isStaff) || (a.audience === 'customers' && !isStaff)));
    },
  });

  r.add({
    method: 'POST', path: '/announcements/:id/dismiss', summary: 'Dismiss an announcement', tag: 'Announcements', params: id,
    handler: ({ user, params }) => {
      c.db.prepare('INSERT OR IGNORE INTO announcement_dismissals (announcement_id, user_id, dismissed_at) VALUES (?,?,?)').run(params.id, user.id, now());
      return { ok: true };
    },
  });

  r.add({
    method: 'GET', path: '/admin/announcements', summary: 'List all announcements', tag: 'Admin · Support',
    auth: { permission: 'announcement.manage' },
    handler: () => fromRows(c.db.prepare('SELECT * FROM announcements ORDER BY created_at DESC').all()),
  });

  r.add({
    method: 'POST', path: '/admin/announcements', summary: 'Publish an in-app announcement', tag: 'Admin · Support',
    auth: { permission: 'announcement.manage' },
    body: z.object({ title: z.string().trim().min(2).max(120), body: z.string().trim().min(2).max(500), tone: z.enum(['info', 'success', 'warning']).default('info'), audience: z.enum(['all', 'customers', 'staff']).default('all'), active: z.boolean().default(true) }),
    handler: ({ user, body, req }) => {
      const aid = newId('ann');
      c.db.prepare('INSERT INTO announcements (id, title, body, tone, audience, active, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)').run(aid, body.title, body.body, body.tone, body.audience, body.active ? 1 : 0, user.id, now());
      c.audit.record(user, req, { action: 'announcement.created', entityType: 'announcement', entityId: aid, after: body });
      return created(fromRows(c.db.prepare('SELECT * FROM announcements WHERE id = ?').all(aid))[0]);
    },
  });

  r.add({
    method: 'DELETE', path: '/admin/announcements/:id', summary: 'Deactivate an announcement', tag: 'Admin · Support',
    auth: { permission: 'announcement.manage' }, params: id,
    handler: ({ params }) => { c.db.prepare('UPDATE announcements SET active = 0 WHERE id = ?').run(params.id); return { ok: true }; },
  });

  // ========== 16. Customer API Keys & Outbound Webhooks ==========
  r.add({
    method: 'GET', path: '/account/api-keys', summary: 'List my API keys (masked)', tag: 'Developer',
    handler: ({ user }) => fromRows(c.db.prepare('SELECT id, name, key_prefix, scopes_json, last_used_at, expires_at, revoked_at, created_at FROM api_keys WHERE user_id = ? ORDER BY created_at DESC').all(user.id)).map((x: any) => ({ ...x, scopes: Array.isArray(x.scopes) ? x.scopes : [] })),
  });

  r.add({
    method: 'POST', path: '/account/api-keys', summary: 'Create a customer API key (plaintext returned once)', tag: 'Developer',
    body: z.object({ name: z.string().trim().min(2).max(60), scopes: z.array(z.enum(['projects:read', 'projects:write', 'catalogue:read'])).min(1).default(['projects:read', 'catalogue:read']) }),
    handler: ({ user, body, req }) => {
      const kid = newId('key');
      const plaintext = `slk_${randomBytes(24).toString('hex')}`;
      const prefix = plaintext.slice(0, 12);
      const ts = now();
      c.db.prepare('INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scopes_json, created_at) VALUES (?,?,?,?,?,?,?)')
        .run(kid, user.id, body.name, prefix, hashToken(plaintext), JSON.stringify(body.scopes), ts);
      c.audit.record(user, req, { action: 'api_key.created', entityType: 'api_key', entityId: kid, after: { name: body.name, prefix, scopes: body.scopes } });
      return created({ id: kid, name: body.name, keyPrefix: prefix, scopes: body.scopes, key: plaintext, lastUsedAt: null, expiresAt: null, revokedAt: null, createdAt: ts });
    },
  });

  r.add({
    method: 'DELETE', path: '/account/api-keys/:id', summary: 'Revoke an API key', tag: 'Developer', params: id,
    handler: ({ user, params, req }) => {
      const res = c.db.prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL').run(now(), params.id, user.id);
      if (!res.changes) throw notFound('API key');
      c.audit.record(user, req, { action: 'api_key.revoked', entityType: 'api_key', entityId: params.id });
      return { ok: true };
    },
  });

  r.add({
    method: 'GET', path: '/account/webhooks', summary: 'List my outbound webhooks', tag: 'Developer',
    handler: ({ user }) => fromRows(c.db.prepare('SELECT id, url, events_json, active, failure_count, last_delivery_at, created_at FROM outbound_webhooks WHERE user_id = ? ORDER BY created_at DESC').all(user.id)).map((x: any) => ({ ...x, active: !!x.active, events: Array.isArray(x.events) ? x.events : [] })),
  });

  r.add({
    method: 'POST', path: '/account/webhooks', summary: 'Register an outbound webhook endpoint', tag: 'Developer',
    body: z.object({ url: z.string().url().max(300), events: z.array(z.string().max(60)).min(1).default(['project.ready', 'project.failed']) }),
    handler: ({ user, body, req }) => {
      if (!isSafeWebhookUrl(body.url)) throw badRequest('Webhook URL must be a public http(s) endpoint.');
      const wid = newId('wh'); const secret = `whsec_${randomBytes(20).toString('hex')}`; const ts = now();
      c.db.prepare('INSERT INTO outbound_webhooks (id, user_id, url, events_json, secret_enc, active, failure_count, created_at) VALUES (?,?,?,?,?,1,0,?)')
        .run(wid, user.id, body.url, JSON.stringify(body.events), encryptString(secret, c.env.SECRETS_ENCRYPTION_KEY), ts);
      c.audit.record(user, req, { action: 'webhook.created', entityType: 'webhook', entityId: wid, after: { url: body.url, events: body.events } });
      return created({ id: wid, url: body.url, events: body.events, active: true, failureCount: 0, lastDeliveryAt: null, secret, createdAt: ts });
    },
  });

  r.add({
    method: 'DELETE', path: '/account/webhooks/:id', summary: 'Delete an outbound webhook', tag: 'Developer', params: id,
    handler: ({ user, params }) => {
      const res = c.db.prepare('DELETE FROM outbound_webhooks WHERE id = ? AND user_id = ?').run(params.id, user.id);
      if (!res.changes) throw notFound('Webhook');
      return { ok: true };
    },
  });

  r.add({
    method: 'GET', path: '/account/webhooks/:id/deliveries', summary: 'Recent delivery attempts for a webhook', tag: 'Developer', params: id,
    handler: ({ user, params }) => {
      if (!c.db.prepare('SELECT 1 FROM outbound_webhooks WHERE id = ? AND user_id = ?').get(params.id, user.id)) throw notFound('Webhook');
      return fromRows(c.db.prepare('SELECT id, webhook_id, event_type, status_code, ok, error, attempted_at FROM webhook_deliveries WHERE webhook_id = ? ORDER BY attempted_at DESC LIMIT 30').all(params.id)).map((x: any) => ({ ...x, ok: !!x.ok }));
    },
  });

  r.add({
    method: 'POST', path: '/account/webhooks/:id/test', summary: 'Send a signed test ping to a webhook', tag: 'Developer', params: id,
    rateLimit: { max: 5, timeWindow: '1 minute' },
    handler: async ({ user, params }) => {
      if (!c.db.prepare('SELECT 1 FROM outbound_webhooks WHERE id = ? AND user_id = ?').get(params.id, user.id)) throw notFound('Webhook');
      await dispatchUserWebhook(c, user.id, 'webhook.test', { message: 'Solucien outbound webhook test' }, { onlyWebhookId: params.id });
      return { ok: true };
    },
  });

  // ========== 17. Web Push Subscriptions ==========
  r.add({
    method: 'GET', path: '/notifications/push/vapid-key', summary: 'Public VAPID key for browser push subscriptions', tag: 'Notifications',
    handler: () => ({ publicKey: c.env.VAPID_PUBLIC_KEY ?? null, configured: !!(c.env.VAPID_PUBLIC_KEY && c.env.VAPID_PRIVATE_KEY) }),
  });

  r.add({
    method: 'POST', path: '/notifications/push/subscribe', summary: 'Save a Web Push subscription for this device', tag: 'Notifications',
    body: z.object({ endpoint: z.string().url().max(600), keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(6).max(100) }) }),
    handler: ({ user, body, req }) => {
      c.db.prepare(`INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at) VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(user_id, endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`)
        .run(newId('psh'), user.id, body.endpoint, body.keys.p256dh, body.keys.auth, String(req.headers['user-agent'] ?? '').slice(0, 200) || null, now());
      return { ok: true };
    },
  });

  r.add({
    method: 'DELETE', path: '/notifications/push/subscribe', summary: 'Remove a Web Push subscription', tag: 'Notifications',
    body: z.object({ endpoint: z.string().url().max(600) }),
    handler: ({ user, body }) => {
      c.db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(user.id, body.endpoint);
      return { ok: true };
    },
  });

  return r;
}
