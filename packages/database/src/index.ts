import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { MIGRATIONS } from './migrations';

export type Db = Database.Database;
export { MIGRATIONS };

export function openDatabase(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  return db;
}

export function migrate(db: Db): string[] {
  db.exec('CREATE TABLE IF NOT EXISTS _migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const done = new Set((db.prepare('SELECT id FROM _migrations').all() as Array<{ id: string }>).map((r) => r.id));
  const applied: string[] = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    db.transaction(() => {
      db.exec(m.sql);
      db.prepare('INSERT INTO _migrations (id, applied_at) VALUES (?, ?)').run(m.id, new Date().toISOString());
    })();
    applied.push(m.id);
  }
  return applied;
}

// ---------- row mapping: snake_case <-> camelCase, *_json columns <-> objects ----------
const toCamelKey = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const toSnakeKey = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

export function fromRow<T = any>(row: Record<string, unknown> | undefined | null): T | undefined {
  if (!row) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k.endsWith('_json')) {
      let parsed: unknown = null;
      if (typeof v === 'string') { try { parsed = JSON.parse(v); } catch { parsed = null; } }
      out[toCamelKey(k.slice(0, -5))] = parsed;
    } else out[toCamelKey(k)] = v;
  }
  return out as T;
}
export const fromRows = <T = any>(rows: unknown[]): T[] => rows.map((r) => fromRow<T>(r as Record<string, unknown>)!);

function toColumns(obj: Record<string, unknown>, jsonKeys: ReadonlySet<string>) {
  const cols: string[] = []; const vals: unknown[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (jsonKeys.has(k)) { cols.push(`${toSnakeKey(k)}_json`); vals.push(JSON.stringify(v)); }
    else {
      cols.push(toSnakeKey(k));
      vals.push(typeof v === 'boolean' ? (v ? 1 : 0) : v);
    }
  }
  return { cols, vals };
}

/** Minimal typed-ish repository helper. Table/column names come from code, never from user input. */
export class Table<T extends { id: string } = any> {
  constructor(readonly db: Db, readonly name: string, readonly jsonKeys: ReadonlySet<string> = new Set()) {}
  get(id: string): T | undefined { return fromRow<T>(this.db.prepare(`SELECT * FROM ${this.name} WHERE id = ?`).get(id) as any); }
  find(where: Record<string, unknown>): T | undefined {
    const { cols, vals } = toColumns(where, this.jsonKeys);
    return fromRow<T>(this.db.prepare(`SELECT * FROM ${this.name} WHERE ${cols.map((c) => `${c} = ?`).join(' AND ')} LIMIT 1`).get(...(vals as any[])) as any);
  }
  insert(obj: Record<string, unknown>): void {
    const { cols, vals } = toColumns(obj, this.jsonKeys);
    this.db.prepare(`INSERT INTO ${this.name} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...(vals as any[]));
  }
  update(id: string, patch: Record<string, unknown>): void {
    const { cols, vals } = toColumns(patch, this.jsonKeys);
    if (!cols.length) return;
    this.db.prepare(`UPDATE ${this.name} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...(vals as any[]), id);
  }
  delete(id: string): void { this.db.prepare(`DELETE FROM ${this.name} WHERE id = ?`).run(id); }
}

export const now = () => new Date().toISOString();
