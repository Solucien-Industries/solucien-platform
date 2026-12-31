# Solucien Platform

A production-ready web platform: a **Template Marketplace** where customers pick a reviewed template and get it provisioned as their own private GitHub repository, an **Admin Panel** for staff to manage, review and publish templates, and the **API** behind both. Payments, promotions, notifications and social sign-in are optional modules that can be switched off without code changes.

```
apps/
  api/      Fastify + TypeScript REST API (OpenAPI at /docs)
  web/      Customer site  (React + Vite)
  admin/    Admin panel    (React + Vite)
packages/
  ui/ auth/ permissions/ payments/ promotions/ notifications/
  database/ api-client/ config/ types/ utils/
tests/      integration · security · unit · e2e (Playwright)
deploy/     nginx config + runtime-config entrypoint for the front-end images
docs/       architecture · deployment · GitHub setup · security · operations · BMad
```

## Quick start (local)

Requires Node 22+.

```bash
cp .env.example .env        # defaults run everything in sandbox mode
npm install
npm run dev                 # API :4000 · customer site :5173 · admin :5174
```

Seeded demo accounts (local only — password `Solucien!Demo2026`):

| Email | Role | Can do |
|---|---|---|
| `admin@solucien.test` | Super Admin | Everything |
| `editor@solucien.test` | Catalogue Editor | Draft and edit templates, submit for review |
| `reviewer@solucien.test` | Reviewer | Approve or request changes |
| `publisher@solucien.test` | Publisher | Publish, deprecate, archive |
| `support@solucien.test` | Support | View users, payments, provisioning; no secrets or refunds |
| `customer@solucien.test` | Customer | Customer site only |

Try it: sign in to the customer site → open **Booking & Scheduling** → *Use this template*. A project named `Fail …` fails once on purpose so you can see **Retry safely**. In **Admin → Templates → Restaurant Ordering App**, walk a template through review and publishing with different roles.

## Commands

| | |
|---|---|
| `npm run dev` | Run API + both front-ends with hot reload |
| `npm run build` | Build everything (Turborepo, cached) |
| `npm run typecheck` · `npm run lint` | Static checks across the monorepo |
| `npm test` | Unit tests in every package/app |
| `npm run test:integration` · `test:security` | API tests against an in-memory database |
| `npm run test:e2e` | Playwright browser tests (`npx playwright install chromium` first) |
| `docker compose up --build` | Production-like stack |
| `node scripts/affected.mjs` | Which workspaces a change affects (used by CI) |

## Using your GitHub organisation

Templates are read from **`Solucien-Industries`** and customer projects are created as private repositories. Both are configurable. Follow **[docs/github-setup.md](docs/github-setup.md)** to create the GitHub App, then set `GITHUB_MODE=live`.

## Deploying

See **[docs/deployment.md](docs/deployment.md)** — Docker images for all three apps, a staging→production pipeline, environment reference, backups, and a production checklist.

## What is and isn't verified

**Verified in this repository (run on every PR):** 45 Turborepo tasks (typecheck, lint, tests and production builds for all 14 workspaces); 47 package and UI tests; and **88 integration, security and tooling tests** against the real API — auth and lockout, the RBAC matrix, the template workflow, provisioning with retry and idempotency, tenant isolation, signed-webhook payments, voucher double-spend, secrets handling, upload validation, production-config guards, and dependency-aware change detection. The built API has also been booted for real in development and production modes.

**Needs your environment to verify** (written and unit-tested against fakes, but not exercised against the real service): live GitHub provisioning (needs your GitHub App), Google sign-in (needs OAuth credentials), Paystack (needs keys), real email (needs a Resend key), Docker image builds, and the Playwright suite. Each is behind a switch that defaults to a safe sandbox.

**Deliberately out of scope for this release:** a visual website editor, phone-OTP and other social providers (adapter interfaces are in place), additional payment processors beyond Sandbox and Paystack, and horizontal scaling of the API (SQLite is single-node; see the upgrade path in [docs/architecture.md](docs/architecture.md)).
