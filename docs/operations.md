# Operations runbook

## Health
`GET /health` (process up) · `GET /health/ready` (database reachable; reports `provisioning: sandbox|live`).

## Common situations

**Customers report projects stuck on "Setting up"** → *Admin → Provisioning* (filter *Running*/*Failed*). Open the job: the failed stage and a safe error message are shown. *Retry* resumes at the failed stage. Jobs running longer than `JOB_TIMEOUT_MS` (10 min) are failed automatically; interrupted jobs are re-queued on restart.

**A template needs to be pulled** → *Admin → Templates → (template) → Unpublish* (reversible) or *Deprecate* (notifies owners of existing projects). Existing projects are never altered.

**Someone left the team** → *Admin → Users → Suspend*. All their sessions are revoked immediately.

**Customer disputes a charge** → *Admin → Payments → Refund* (needs `payment.refund`). Partial refunds supported; everything is audited.

**Support needs to see a customer's configuration** → a super admin grants time-limited access from the project's support view with a reason (ticket reference). It appears in the audit log.

**A tag was moved in a template repository** → *Source & versions → Verify* reports the mismatch. Provisioning keeps using the originally pinned commit; register a new version to ship the change.

**Disable a feature quickly** → *Admin → Platform settings → Modules* (takes effect immediately, no deploy).

## Rotating secrets
- **GitHub App key**: generate a new key in GitHub, paste it in *Sources & GitHub → Update credentials*, click *Test connection*, then delete the old key in GitHub.
- **`SECRETS_ENCRYPTION_KEY`**: stored GitHub credentials become unreadable after changing it. Change the key, then re-enter the credentials in the admin panel.
- **Payment keys**: update the environment variable and redeploy.

## Logs and monitoring
Structured JSON on stdout (Pino). Alert on: `/health/ready` failures, rising `5xx`, jobs in `failed` status (dashboard shows templates with repeated failures), and webhook `401`s (possible misconfigured secret or attack).

## Database
Migrations are additive and run on start (`node migrate.js` in the container). Never edit an applied migration; add a new one in `packages/database/src/migrations.ts`.
