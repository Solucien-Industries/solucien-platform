# Architecture

> The specification asks for an architecture review before implementation. This document is that package: it records the decisions, the module boundaries and the trade-offs so they can be challenged.

## Shape

Three deployables, one shared set of packages, one repository.

```
 Customer site ─┐                       ┌─ SQLite (WAL) on a persistent volume
                ├──►  REST API (Fastify) ┤
 Admin panel  ──┘     │  │  │            └─ GitHub App (provisioning) · Paystack · Resend · Google
                      │  │  └─ in-process durable job runner (provisioning)
                      │  └──── module gates (marketplace · payments · promotions · notifications · socialLogin)
                      └─────── RBAC (permissions enforced per route)
```

The API is the only place business rules live. The front-ends hide UI the user can't use, but that is convenience, not security: every route declares its auth mode and permission, and tests assert it.

## Key decisions

| Decision | Why | Trade-off / exit |
|---|---|---|
| **Monorepo (npm workspaces + Turborepo)** | One change can update API, UI and types atomically; shared packages are versioned together | CI must be dependency-aware → `scripts/affected.mjs` |
| **Shared packages export TypeScript source** | No per-package build step; instant dev feedback | The API is bundled (tsup) so workspace code ships inside it |
| **Declarative routes** (`defineRoute`-style registry) | One definition drives validation (Zod), authentication, permission, module gating **and** OpenAPI | Custom, ~100 lines, but easy to replace |
| **SQLite (WAL) + migrations** | Zero-ops, transactional, fast for this workload; deploys as one container + volume | Single writer node. Upgrade path: the `Table` helper and SQL are the only coupling; swap `packages/database` for Postgres (the schema is portable) |
| **DB-backed job queue in the API process** | Provisioning must survive restarts and be retryable; no Redis to operate | Throughput is one worker. Replace `JobRunner` with a queue consumer when scaling out |
| **Opaque server-side sessions** (hashed tokens) | Instant revocation on password reset, role change or suspension | A DB read per request (cheap) |
| **Bearer tokens in `localStorage`** | Works across separate origins with no cookie/CSRF complexity | XSS exposure is mitigated by strict CSP on the front-end images and no `dangerouslySetInnerHTML`. If you serve all three apps under one registrable domain you can switch to `HttpOnly` cookies |
| **Pinned commit SHAs, immutable versions** | A moved tag can never change what a customer receives; a DB trigger forbids editing a registered version | New release = new version |
| **Provider adapters** for payments / auth / email / GitHub | Swap providers by configuration; every adapter has a sandbox | Only Sandbox + Paystack, Google, Resend, GitHub are implemented |

## Provisioning pipeline

`validate → repository → template → configuration → finalize`

Each stage is **checkpointed** in the database and **idempotent** against the outside world (the repository name is reserved on the project before creation; creation checks existence; the push checks for existing commits; the config file is upserted). A retry therefore resumes at the failed stage and can never create a second repository. Jobs interrupted by a crash are re-queued at startup; jobs running past `JOB_TIMEOUT_MS` fail with a clear error.

## Template lifecycle

```
draft ─submit→ in_review ─approve→ approved ─publish→ published ─deprecate→ deprecated ─archive→ archived
   ▲──────────reject──────┘                     └─unpublish→ approved
```

Each transition requires its own permission (`submit_review`, `approve`, `publish`, `deprecate`, `archive`). A published template can receive a **new version** without leaving the marketplace: the new version goes through review, and publishing it supersedes the old one atomically. Publishing is blocked until readiness checks pass: complete metadata, approved source, pinned commit, docs link, passing CI/security/dependency/docs/licence checks, and an approval.

## Payments

Methods (how a customer pays) are separate from providers (who processes it). Checkout is: **quote** (server-priced; discounts → fees → tax → voucher) → **order** (atomic: coupon reservation + voucher debit) → **provider initiation** (ordered by configured priority, with fallback) → **signed webhook** (verified over the raw body, replay-safe, amount-checked) → **settlement** (receipt, entitlement/credit, ledger) or **release** (voucher and coupon restored). Amounts are integers in minor units. Coupons change prices; vouchers/credit carry value with a ledger.

## Module gating

Turning a module off in **Admin → Platform settings** immediately removes its API routes (`404 MODULE_DISABLED`), stops its background work, and hides it from both UIs via `/config/public`.

## Extending

- **New payment provider**: implement `PaymentProvider` in `packages/payments/src/providers`, register it in `apps/api/src/app.ts`.
- **New social provider**: implement `OAuthProvider` in `packages/auth/src/server.ts`; add it to `AUTH_METHODS`.
- **New permission**: add to `packages/permissions`, decorate the route, add it to a role — the admin matrix picks it up automatically.
- **New module**: add to `MODULES` in `packages/config`, set `module:` on its routes, gate its UI.
