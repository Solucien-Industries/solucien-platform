import { newId } from '@solucien/utils';
import type { Env } from '@solucien/config';
import type { MonitoringStats, ErrorEventDto } from '@solucien/types';
import { fromRows, now, type Db } from '@solucien/database';

function parseSentryDsn(dsn: string): { endpoint: string; publicKey: string } | null {
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.replace(/^\/+/, '');
    if (!u.username || !projectId) return null;
    return { endpoint: `${u.protocol}//${u.host}/api/${projectId}/envelope/`, publicKey: u.username };
  } catch { return null; }
}

export class TelemetryService {
  private samples: number[] = [];
  private readonly maxSamples = 1000;
  private requestsTotal = 0;
  private errors5xxTotal = 0;
  private readonly startedAt = Date.now();
  private sentry: { endpoint: string; publicKey: string } | null;

  constructor(private db: Db, private env: Env, private fetchImpl: typeof fetch = fetch) {
    this.sentry = env.SENTRY_DSN ? parseSentryDsn(env.SENTRY_DSN) : null;
  }

  recordRequest(durationMs: number, statusCode: number) {
    this.requestsTotal++;
    if (statusCode >= 500) this.errors5xxTotal++;
    this.samples.push(Math.max(0, durationMs));
    if (this.samples.length > this.maxSamples) this.samples.shift();
  }

  latencyPercentiles(): { p50: number; p95: number; p99: number; samples: number } {
    if (!this.samples.length) return { p50: 0, p95: 0, p99: 0, samples: 0 };
    const sorted = [...this.samples].sort((a, b) => a - b);
    const pick = (q: number) => Number(sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))]!.toFixed(2));
    return { p50: pick(0.5), p95: pick(0.95), p99: pick(0.99), samples: sorted.length };
  }

  get totals() {
    return { requestsTotal: this.requestsTotal, errors5xxTotal: this.errors5xxTotal, uptimeSeconds: (Date.now() - this.startedAt) / 1000 };
  }

  /** Capture an error locally and forward asynchronously to Sentry/OTLP if configured. Never throws. */
  captureError(err: unknown, ctx: { code?: string; route?: string; method?: string; statusCode?: number; requestId?: string; userId?: string | null; level?: 'error' | 'warn' } = {}) {
    const id = newId('err');
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    const stackExcerpt = err instanceof Error && err.stack ? err.stack.split('\n').slice(0, 6).join('\n').slice(0, 1200) : null;
    const createdAt = now();
    try {
      this.db.prepare(`INSERT INTO error_events (id, level, code, message, route, method, status_code, request_id, user_id, stack_excerpt, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, ctx.level ?? 'error', ctx.code ?? 'INTERNAL', message, ctx.route ?? null, ctx.method ?? null, ctx.statusCode ?? null, ctx.requestId ?? null, ctx.userId ?? null, stackExcerpt, createdAt);
    } catch { /* never fail request path on telemetry write */ }

    if (this.sentry) {
      const event = { event_id: id.replace(/[^a-f0-9]/gi, '').padEnd(32, '0').slice(0, 32), timestamp: createdAt, level: ctx.level ?? 'error', message, tags: { code: ctx.code ?? 'INTERNAL', route: ctx.route ?? '' } };
      const envelope = `${JSON.stringify({ event_id: event.event_id, sent_at: createdAt })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}`;
      void this.fetchImpl(this.sentry.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-sentry-envelope', 'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${this.sentry.publicKey}, sentry_client=solucien-api/1.0` },
        body: envelope,
        signal: AbortSignal.timeout(4000),
      }).catch(() => undefined);
    }
    if (this.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
      const body = {
        resourceSpans: [{
          resource: { attributes: [{ key: 'service.name', value: { stringValue: this.env.OTEL_SERVICE_NAME } }] },
          scopeSpans: [{
            spans: [{
              name: `${ctx.method ?? 'OP'} ${ctx.route ?? 'unknown'}`,
              status: { code: 2, message },
              attributes: [{ key: 'http.status_code', value: { intValue: String(ctx.statusCode ?? 500) } }, { key: 'request.id', value: { stringValue: ctx.requestId ?? '' } }],
            }],
          }],
        }],
      };
      void this.fetchImpl(this.env.OTEL_EXPORTER_OTLP_ENDPOINT, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(4000),
      }).catch(() => undefined);
    }
  }

  snapshot(limit = 30): MonitoringStats {
    const recentErrors = fromRows(this.db.prepare('SELECT id, level, code, message, route, method, status_code, request_id, created_at FROM error_events ORDER BY created_at DESC LIMIT ?').all(limit)) as ErrorEventDto[];
    return {
      requestsTotal: this.requestsTotal,
      errors5xxTotal: this.errors5xxTotal,
      uptimeSeconds: Number(((Date.now() - this.startedAt) / 1000).toFixed(1)),
      latencyMs: this.latencyPercentiles(),
      sentryConfigured: !!this.sentry,
      otelConfigured: !!this.env.OTEL_EXPORTER_OTLP_ENDPOINT,
      recentErrors,
    };
  }
}
