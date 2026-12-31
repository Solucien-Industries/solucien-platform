# Project conventions for coding agents

Solucien Platform — TypeScript monorepo (npm workspaces + Turborepo). Read `README.md` and `docs/architecture.md` first.

## Commands (run before declaring work done)
- `npm run typecheck && npm run lint && npm test` — static checks and unit tests
- `npm run test:integration && npm run test:security` — API tests (in-memory DB, no network)
- `npm run build` — production builds of all workspaces
- `npm run dev` — API :4000, customer site :5173, admin :5174 (demo logins in `README.md`)

## Layout
`apps/api` (Fastify) · `apps/web` (customer) · `apps/admin` · `packages/*` (ui, auth, permissions, payments, promotions, notifications, database, api-client, config, types, utils) · `tests/` · `docs/`

## Rules that must not be broken
1. **Every API route declares its auth mode** (`public` | `optional` | `user` | `{ permission }`) in `apps/api/src/modules/*`. Permissions live in `packages/permissions`; the UI only *hides* things, the API *enforces*.
2. **Database changes are new, additive migrations** in `packages/database/src/migrations.ts`. Never edit an applied migration. Template version source columns are immutable (DB trigger).
3. **Money is integer minor units.** Prices are computed on the server; never trust a client amount.
4. **Sensitive actions write an audit event** (`ctx.audit.record`). Never put secrets, tokens or private keys in audit records, logs or API responses.
5. **Optional features are module-gated** (`module:` on the route + hidden in the UI via `/config/public`).
6. **Provisioning steps are idempotent and checkpointed** — a retry must never create a duplicate repository.
7. **Product UI copy must not mention AI**, and must use the design tokens in `packages/ui/src/styles.css` (no hard-coded colours).
8. New behaviour needs a test; security-relevant behaviour needs a test in `tests/security`.

## Out of scope for app code
`.claude/` and `skills-lock.json` are agent tooling (BMad Method). They are excluded from Docker images and never trigger CI builds.
