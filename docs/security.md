# Security model

## Authentication
- Passwords hashed with **scrypt** (per-user salt, constant-time compare, equal work for unknown accounts). Minimum 10 characters with a letter and number.
- **Opaque session tokens** (256-bit random); only a SHA-256 hash is stored. Sessions are revoked on logout, password change/reset, role change and suspension, and can be listed and revoked by their owner.
- **Account lockout** after 5 failed attempts (15 minutes) plus per-route rate limits. Login errors are identical for unknown accounts and wrong passwords; password-reset responses never reveal whether an account exists.
- Email verification and reset tokens are single-use, expire (24 h / 1 h) and are stored hashed.
- **Social sign-in** uses the authorisation-code flow with a state value bound to the browser by an `HttpOnly` cookie (blocks login CSRF), an allow-list for post-login redirects, and a one-time 60-second code exchange so tokens never appear in URLs. Existing accounts are linked only when the provider asserts a verified email.

## Authorisation
- Every route declares `public`, `optional`, `user`, or a required permission; a test walks the OpenAPI spec and asserts that **every protected route rejects anonymous callers**.
- Roles are data (editable in the admin panel); `super_admin` is fixed. Admins cannot grant roles, self-promote or modify a super admin. An RBAC matrix test pins what each default role may do.
- **Tenant isolation:** customers only reach projects they own or were invited to; everything else returns `404` (never `403`) so existence doesn't leak.
- **Separation of duties** in the template workflow: editors can't approve, reviewers can't publish.
- Support staff **cannot read customer project configuration** unless a super admin grants a documented, time-limited (1–24 h) access that is recorded in the audit log, and every subsequent view is logged.

## Data and secrets
- GitHub credentials are **write-only**: AES-256-GCM encrypted at rest, masked on read, excluded from audit records. Stored credentials take precedence over server environment variables so rotation works without redeploying.
- The audit log is append-only and records who/what/when plus before/after values for sensitive actions (role changes, publishing, config, refunds, credential changes).
- Logs redact `Authorization` and cookies.

## Input handling
- All input validated with Zod at the boundary. SQL uses bound parameters only (a test submits an injection string to search). Links accepted from admins must be `http(s)` (this was caught by a test — `javascript:` URLs would otherwise be stored-XSS).
- Uploads: PNG/JPEG/WebP only, ≤ 2 MB, **verified by file signature** (SVG is rejected because it can carry script), served with `nosniff`.

## Payments
- Prices are computed server-side; the client can't set an amount. Checkout is **idempotent** per customer key.
- Webhooks are verified (HMAC) over the **raw body**, deduplicated by event id, and rejected if the amount doesn't match. Voucher debits are a single conditional `UPDATE` (no double spend); failed payments release coupons and vouchers.

## Transport and browser
- API: Helmet headers, strict CORS allow-list, request IDs, generic 500 errors (no stack traces).
- Front-end images: CSP (`script-src 'self'`), `X-Frame-Options: DENY`, `nosniff`, referrer policy.

## Supply chain
- Dependabot, `npm audit` (fails on high/critical), CodeQL and gitleaks on every PR; images are built from a lockfile.

## Known limitations (be aware)
- Tokens live in `localStorage` (see [architecture.md](architecture.md) for the trade-off).
- No MFA yet. Admin sign-in is password-only; put the admin panel behind your SSO/VPN/IP allow-list if you need stronger assurance.
- SQLite file encryption at rest relies on your host's disk encryption.
