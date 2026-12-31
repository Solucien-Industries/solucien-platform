import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { Db } from '@solucien/database';
import { now } from '@solucien/database';
import { maskSecret } from '@solucien/utils';

/** AES-256-GCM encrypted secret store. Values are write-only through the API; only a masked hint is ever returned. */
export class SecretsService {
  private key: Buffer;
  constructor(private db: Db, keyMaterial: string | undefined) {
    this.key = createHash('sha256').update(keyMaterial ?? 'dev-only-insecure-key').digest();
  }
  set(name: string, value: string, actorId: string | null) {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    const ct = Buffer.concat([c.update(value, 'utf8'), c.final()]);
    this.db.prepare(`INSERT INTO secrets (key, ciphertext, iv, tag, hint, updated_at, updated_by) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET ciphertext=excluded.ciphertext, iv=excluded.iv, tag=excluded.tag, hint=excluded.hint, updated_at=excluded.updated_at, updated_by=excluded.updated_by`)
      .run(name, ct.toString('base64'), iv.toString('base64'), c.getAuthTag().toString('base64'), maskSecret(value), now(), actorId);
  }
  get(name: string): string | null {
    const r = this.db.prepare('SELECT * FROM secrets WHERE key = ?').get(name) as any;
    if (!r) return null;
    const d = createDecipheriv('aes-256-gcm', this.key, Buffer.from(r.iv, 'base64'));
    d.setAuthTag(Buffer.from(r.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(r.ciphertext, 'base64')), d.final()]).toString('utf8');
  }
  hint(name: string): string | null {
    return (this.db.prepare('SELECT hint FROM secrets WHERE key = ?').get(name) as { hint: string } | undefined)?.hint ?? null;
  }
  has(name: string) { return this.hint(name) !== null; }
}
