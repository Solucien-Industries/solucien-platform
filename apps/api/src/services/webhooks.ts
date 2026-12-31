import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { fromRows, now } from '@solucien/database';
import { newId } from '@solucien/utils';
import type { AppContext } from '../context';

function deriveKey(rawKey?: string): Buffer {
  return createHash('sha256').update(rawKey || 'dev-only-ephemeral-solucien-secret-key').digest();
}

export function encryptString(plain: string, rawKey?: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(rawKey), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${ct.toString('base64url')}`;
}

export function decryptString(packed: string, rawKey?: string): string {
  const [ivB, tagB, ctB] = packed.split('.');
  if (!ivB || !tagB || !ctB) throw new Error('Malformed ciphertext');
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(rawKey), Buffer.from(ivB, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ctB, 'base64url')), decipher.final()]).toString('utf8');
}

/** Rejects non-http(s) URLs and loopback/private/link-local hosts to prevent SSRF. */
export function isSafeWebhookUrl(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (!['https:', 'http:'].includes(u.protocol)) return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) return false;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
  }
  return true;
}

export function signWebhookPayload(payload: string, secret: string, timestamp: string): string {
  return `t=${timestamp},v1=${createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex')}`;
}

export async function dispatchUserWebhook(
  c: AppContext,
  userId: string,
  eventType: string,
  data: Record<string, unknown>,
  opts: { onlyWebhookId?: string; fetchImpl?: typeof fetch } = {},
) {
  const rows = fromRows(
    opts.onlyWebhookId
      ? c.db.prepare('SELECT * FROM outbound_webhooks WHERE id = ? AND user_id = ?').all(opts.onlyWebhookId, userId)
      : c.db.prepare('SELECT * FROM outbound_webhooks WHERE user_id = ? AND active = 1').all(userId),
  ) as any[];
  const f = opts.fetchImpl ?? fetch;
  const payload = JSON.stringify({ event: eventType, timestamp: now(), data });
  const ts = String(Math.floor(Date.now() / 1000));

  for (const wh of rows) {
    const events: string[] = Array.isArray(wh.events) ? wh.events : [];
    if (!opts.onlyWebhookId && !events.includes('*') && !events.includes(eventType)) continue;
    if (!isSafeWebhookUrl(wh.url)) {
      c.db.prepare('INSERT INTO webhook_deliveries (id, webhook_id, event_type, payload_json, status_code, ok, error, attempted_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(newId('whd'), wh.id, eventType, payload, null, 0, 'Blocked unsafe target URL', now());
      continue;
    }
    let statusCode: number | null = null;
    let ok = false;
    let error: string | null = null;
    try {
      const secret = decryptString(wh.secretEnc, c.env.SECRETS_ENCRYPTION_KEY);
      const res = await f(wh.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Solucien-Webhooks/1.0',
          'X-Solucien-Event': eventType,
          'X-Solucien-Signature': signWebhookPayload(payload, secret, ts),
        },
        body: payload,
        signal: AbortSignal.timeout(5000),
      });
      statusCode = res.status;
      ok = res.ok;
      if (!ok) error = `HTTP ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 200) : 'Delivery failed';
    }
    const at = now();
    c.db.prepare('INSERT INTO webhook_deliveries (id, webhook_id, event_type, payload_json, status_code, ok, error, attempted_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(newId('whd'), wh.id, eventType, payload, statusCode, ok ? 1 : 0, error, at);
    c.db.prepare('UPDATE outbound_webhooks SET failure_count = ?, last_delivery_at = ? WHERE id = ?')
      .run(ok ? 0 : (wh.failureCount ?? 0) + 1, at, wh.id);
  }
}
