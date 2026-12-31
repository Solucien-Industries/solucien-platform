import type { FastifyRequest } from 'fastify';
import { fromRows } from '@solucien/database';
import { newId } from '@solucien/utils';
import type { Db } from '@solucien/database';
import type { Tables, AuthUser } from '../context';

export interface AuditInput { action: string; entityType: string; entityId?: string | null; before?: unknown; after?: unknown; meta?: unknown }

/** Append-only audit trail. Callers must never pass secrets or credential material. */
export class AuditService {
  constructor(private db: Db, private t: Tables) {}
  record(actor: Pick<AuthUser, 'id' | 'email'> | null, req: FastifyRequest | null, e: AuditInput) {
    this.t.audit.insert({
      id: newId('aud'), actorId: actor?.id ?? null, actorEmail: actor?.email ?? null, action: e.action, entityType: e.entityType, entityId: e.entityId ?? null,
      before: e.before ?? null, after: e.after ?? null, meta: e.meta ?? null, ip: req?.ip ?? null, createdAt: new Date().toISOString(),
    });
  }
  list(f: { entityType?: string; entityId?: string; action?: string; limit: number; offset: number }) {
    const where: string[] = []; const args: unknown[] = [];
    if (f.entityType) { where.push('entity_type = ?'); args.push(f.entityType); }
    if (f.entityId) { where.push('entity_id = ?'); args.push(f.entityId); }
    if (f.action) { where.push('action LIKE ?'); args.push(`${f.action}%`); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (this.db.prepare(`SELECT COUNT(*) c FROM audit_events ${w}`).get(...(args as any[])) as { c: number }).c;
    const rows = this.db.prepare(`SELECT * FROM audit_events ${w} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`).all(...(args as any[]), f.limit, f.offset);
    return { items: fromRows(rows), total };
  }
}
