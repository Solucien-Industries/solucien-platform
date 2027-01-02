import { describe, it, expect } from 'vitest';
import { openDatabase, migrate, Table, fromRow, fromRows } from './index';

describe('database helpers', () => {
  it('runs migrations idempotently on an in-memory SQLite database', () => {
    const db = openDatabase(':memory:');
    const first = migrate(db);
    const second = migrate(db);
    expect(first.length).toBeGreaterThan(0);
    expect(second).toEqual([]);
    db.close();
  });

  it('maps snake_case and *_json columns to camelCase objects', () => {
    const row = fromRow({ id: 'x1', created_at: '2026-01-01', meta_json: '{"ok":true}', broken_json: '{bad' });
    expect(row).toEqual({ id: 'x1', createdAt: '2026-01-01', meta: { ok: true }, broken: null });
    expect(fromRows([{ user_id: 'u1' }])).toEqual([{ userId: 'u1' }]);
    expect(fromRow(undefined)).toBeUndefined();
  });

  it('supports Table CRUD with boolean coercion and JSON columns', () => {
    const db = openDatabase(':memory:');
    db.exec('CREATE TABLE items (id TEXT PRIMARY KEY, is_active INTEGER NOT NULL, payload_json TEXT NOT NULL)');
    const items = new Table<{ id: string; isActive: number; payload: { n: number } }>(db, 'items', new Set(['payload']));
    items.insert({ id: 'i1', isActive: true, payload: { n: 42 } });
    expect(items.get('i1')).toEqual({ id: 'i1', isActive: 1, payload: { n: 42 } });
    expect(items.find({ isActive: true })?.id).toBe('i1');
    items.update('i1', { isActive: false, payload: { n: 99 } });
    expect(items.get('i1')).toEqual({ id: 'i1', isActive: 0, payload: { n: 99 } });
    items.delete('i1');
    expect(items.get('i1')).toBeUndefined();
    db.close();
  });
});
