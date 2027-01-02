import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z, type ZodTypeAny } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { hasPermission, type Permission } from '@solucien/permissions';
import type { ModuleId } from '@solucien/config';
import type { PageMeta } from '@solucien/types';
import type { AppContext, AuthUser } from './context';

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}
export const badRequest = (m: string, details?: unknown) => new HttpError(400, 'BAD_REQUEST', m, details);
export const unauthorized = (m = 'Authentication required') => new HttpError(401, 'UNAUTHENTICATED', m);
export const forbidden = (m = 'You do not have permission to do that') => new HttpError(403, 'FORBIDDEN', m);
export const notFound = (what = 'Resource') => new HttpError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (m: string, code = 'CONFLICT') => new HttpError(409, code, m);

export class Paged<T> { constructor(public items: T[], public meta: PageMeta) {} }
export const paged = <T>(items: T[], page: number, pageSize: number, total: number) => new Paged(items, { page, pageSize, total });
export class Status<T> { constructor(public code: number, public data: T) {} }
export const created = <T>(data: T) => new Status(201, data);
export const accepted = <T>(data: T) => new Status(202, data);

export type AuthMode = 'public' | 'optional' | 'user' | { permission: Permission } | { anyOf: Permission[] };
export interface RouteCtx<B, Q, P> { req: FastifyRequest; reply: FastifyReply; user: AuthUser; body: B; query: Q; params: P }

export type ApiKeyScope = 'projects:read' | 'projects:write' | 'catalogue:read';
export interface RouteDef<B = any, Q = any, P = any> {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string; summary: string; tag: string;
  auth?: AuthMode; scope?: ApiKeyScope; module?: ModuleId; body?: z.ZodType<B, any, any>; query?: z.ZodType<Q, any, any>; params?: z.ZodType<P, any, any>;
  rateLimit?: { max: number; timeWindow: string }; raw?: boolean;
  handler(c: RouteCtx<B, Q, P>): Promise<unknown> | unknown;
}

/** Declarative route registry: one definition drives validation, authorization, module gating and OpenAPI. */
export class Routes {
  readonly defs: RouteDef[] = [];
  add<B, Q, P>(d: RouteDef<B, Q, P>) { this.defs.push(d as RouteDef); }
}

function formatZod(e: z.ZodError) {
  return e.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
}

export function registerRoutes(app: FastifyInstance, ctx: AppContext, routes: Routes, prefix = '/api/v1') {
  for (const d of routes.defs) {
    app.route({
      method: d.method, url: `${prefix}${d.path}`,
      config: d.rateLimit ? { rateLimit: d.rateLimit } : {},
      handler: async (req, reply) => {
        if (d.module && !(await ctx.settings.moduleEnabled(d.module))) throw new HttpError(404, 'MODULE_DISABLED', 'This feature is not enabled');
        const mode = d.auth ?? 'user';
        let user: AuthUser | null = null;
        if (mode !== 'public') {
          user = await ctx.authenticate(req, mode === 'optional');
          if (!user && mode !== 'optional') throw unauthorized();
          if (user && user.apiKeyScopes) {
            if (!d.scope || !user.apiKeyScopes.includes(d.scope)) {
              throw new HttpError(403, 'INSUFFICIENT_SCOPE', 'This API key does not have permission for this endpoint.');
            }
          }
          if (user && typeof mode === 'object') {
            const ok = 'permission' in mode ? hasPermission(user, mode.permission) : mode.anyOf.some((p) => hasPermission(user!, p));
            if (!ok) throw forbidden();
          }
        }
        const parse = <T>(schema: z.ZodType<T, any, any> | undefined, v: unknown): T => {
          if (!schema) return undefined as T;
          const r = schema.safeParse(v ?? {});
          if (!r.success) throw new HttpError(422, 'VALIDATION_ERROR', 'The request is invalid', formatZod(r.error));
          return r.data;
        };
        const out = await d.handler({ req, reply, user: user as AuthUser, body: parse(d.body, req.body), query: parse(d.query, req.query), params: parse(d.params, req.params) });
        if (d.raw || reply.sent) return reply;
        if (out instanceof Paged) return { data: out.items, meta: out.meta };
        if (out instanceof Status) { reply.code(out.code); return { data: out.data }; }
        return { data: out ?? { ok: true } };
      },
    });
  }
}

export function buildOpenApi(routes: Routes, info: { title: string; version: string }) {
  const paths: Record<string, any> = {};
  const schema = (s: ZodTypeAny) => { const j = zodToJsonSchema(s, { target: 'openApi3', $refStrategy: 'none' }) as any; delete j.$schema; return j; };
  const errRef = { content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } };
  const okSchema = (d: RouteDef) => d.raw
    ? { description: 'Success' }
    : {
      description: 'Success',
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: ['data'],
            properties: {
              data: {},
              meta: { $ref: '#/components/schemas/PageMeta' },
            },
          },
        },
      },
    };
  for (const d of routes.defs) {
    const p = '/api/v1' + d.path.replace(/:([A-Za-z]+)/g, '{$1}');
    const parameters: any[] = [];
    for (const m of d.path.matchAll(/:([A-Za-z]+)/g)) parameters.push({ name: m[1], in: 'path', required: true, schema: { type: 'string' } });
    if (d.query) { const j = schema(d.query); for (const [name, s] of Object.entries<any>(j.properties ?? {})) parameters.push({ name, in: 'query', required: (j.required ?? []).includes(name), schema: s }); }
    const mode = d.auth ?? 'user';
    const responses: Record<string, any> = { '200': okSchema(d) };
    if (d.body || d.query) {
      responses['400'] = { description: 'Bad request', ...errRef };
      responses['422'] = { description: 'Validation error', ...errRef };
    }
    if (mode !== 'public' && mode !== 'optional') responses['401'] = { description: 'Unauthenticated', ...errRef };
    if (typeof mode === 'object') responses['403'] = { description: 'Forbidden', ...errRef };
    if (d.path.includes(':') || d.module) responses['404'] = { description: 'Not found', ...errRef };
    if (d.method !== 'GET') responses['409'] = { description: 'Conflict', ...errRef };
    if (d.rateLimit) responses['429'] = { description: 'Rate limited', ...errRef };
    (paths[p] ??= {})[d.method.toLowerCase()] = {
      summary: d.summary, tags: [d.tag], parameters,
      ...(d.body ? { requestBody: { required: true, content: { 'application/json': { schema: schema(d.body) } } } } : {}),
      ...(mode === 'public' ? {} : mode === 'optional' ? { security: [{}, { bearer: [] }] } : { security: [{ bearer: [] }] }),
      ...(typeof mode === 'object' ? { description: `Requires permission: ${'permission' in mode ? mode.permission : mode.anyOf.join(' | ')}` } : {}),
      responses,
    };
  }
  return {
    openapi: '3.0.3', info, servers: [{ url: '/' }], paths,
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
      schemas: {
        PageMeta: {
          type: 'object',
          required: ['page', 'pageSize', 'total'],
          properties: { page: { type: 'integer' }, pageSize: { type: 'integer' }, total: { type: 'integer' } },
        },
        ErrorEnvelope: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message', 'requestId'],
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                details: {},
                requestId: { type: 'string' },
              },
            },
          },
        },
      },
    },
  };
}

export const pageQuery = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) });
export function offset(q: { page: number; pageSize: number }) { return (q.page - 1) * q.pageSize; }
