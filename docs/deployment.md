# Deployment

Three container images, built by CI and pushed to GitHub Container Registry:

| Image | Serves | Port | State |
|---|---|---|---|
| `solucien-api` | REST API + job runner | 4000 | **SQLite file on a persistent volume at `/data`** |
| `solucien-web` | Customer site (nginx, static) | 80 | none |
| `solucien-admin` | Admin panel (nginx, static) | 80 | none |

The front-end images read the API address at container start (`API_URL`), so **the same image runs in every environment**.

## Recommended topology

```
app.example.com    → solucien-web     (API_URL=https://api.example.com)
admin.example.com  → solucien-admin   (API_URL=https://api.example.com)
api.example.com    → solucien-api  + persistent volume  (HTTPS terminated by your platform)
```

Run **exactly one API instance** (SQLite is single-writer). Platforms that work well: Fly.io, Render (with a disk), Railway (with a volume), or any Docker host/VPS behind Caddy/Traefik/nginx. The two static front-ends can instead be hosted on Cloudflare Pages/Netlify/Vercel — build with `npm run build -w @solucien/web` and provide `/config.js` containing `window.__SOLUCIEN__ = { apiUrl: "https://api.example.com" };`.

## 1. First deployment

1. Create the environment variables below in your platform's secret manager.
2. Deploy `solucien-api` with a volume mounted at `/data`. Migrations run automatically on start.
3. Open `https://api.example.com/health/ready` → `{"status":"ready"}`.
4. Deploy `solucien-web` and `solucien-admin` with `API_URL=https://api.example.com`.
5. Sign in to the admin panel with the bootstrap account and **immediately** change its password and connect GitHub ([github-setup.md](github-setup.md)).

## 2. Production environment variables

| Variable | Required | Notes |
|---|---|---|
| `NODE_ENV=production` | ✔ | Enables the safety checks below |
| `SECRETS_ENCRYPTION_KEY` | ✔ | 32+ random chars (`openssl rand -base64 48`). **Losing it makes stored GitHub credentials unreadable** — back it up separately |
| `API_URL` `WEB_URL` `ADMIN_URL` | ✔ | Public https URLs (used in emails and OAuth redirects) |
| `CORS_ORIGINS` | ✔ | Comma-separated exact origins, e.g. `https://app.example.com,https://admin.example.com`. `*` is rejected |
| `BOOTSTRAP_ADMIN_EMAIL` / `_PASSWORD` | first run | Creates the first super admin if none exists. Remove the password afterwards |
| `PAYMENTS_SANDBOX_SECRET` | ✔ | Must be changed from the default |
| `GITHUB_MODE=live` + `GITHUB_APP_ID`, `GITHUB_INSTALLATION_ID`, `GITHUB_PRIVATE_KEY` | ✔ | See [github-setup.md](github-setup.md). Production **refuses `sandbox`** (it would hand customers simulated repositories) unless you set `ALLOW_SANDBOX_IN_PRODUCTION=true` for a staging/demo deployment |
| `TEMPLATE_SOURCE_ORG` `GITHUB_TARGET_ORG` | | Default `Solucien-Industries` |
| `GOOGLE_CLIENT_ID` / `_SECRET` | optional | Redirect URI: `https://api.example.com/api/v1/auth/oauth/google/callback` |
| `PAYSTACK_SECRET_KEY` | optional | Webhook URL: `https://api.example.com/api/v1/payments/webhooks/paystack` |
| `RESEND_API_KEY` `MAIL_FROM` | recommended | Without it, emails are only recorded in the database — **users will not receive verification or reset mail** |
| `DATABASE_PATH` | | Defaults to `/data/solucien.sqlite` in the image |

**The API refuses to start in production** if `SECRETS_ENCRYPTION_KEY` is missing, `CORS_ORIGINS` contains `*`, the mock login provider is on, the sandbox webhook secret is the default, demo data seeding is enabled, or GitHub is left in sandbox mode. Sandbox payments are disabled by default in production; enable the Paystack provider in **Admin → Payments**.

## 3. CI/CD

- **Pull requests** run `CI`, `Security` and `E2E`. Checks are *dependency-aware*: a change to `packages/permissions` re-verifies the API and both front-ends; a docs change verifies nothing. Required check names stay stable even when a job is skipped.
- **Push to `main`** builds and pushes images tagged with the commit SHA, then deploys to **staging** via deploy hooks.
- **Production** is promoted by running the *Deploy* workflow manually with `environment=production`. Configure **required reviewers** on the `production` GitHub Environment so a human approves it.

One-time repository setup:

```bash
./scripts/apply-branch-protection.sh Solucien-Industries/<repo>
```
then create the `staging` and `production` Environments and add `DEPLOY_HOOK_API`, `DEPLOY_HOOK_WEB`, `DEPLOY_HOOK_ADMIN` secrets (your platform's deploy webhook URLs) and an `API_HEALTH_URL` variable for the post-deploy smoke test.

## 4. Backups and recovery

The database is one file. **Back it up.**

- Nightly: `sqlite3 /data/solucien.sqlite ".backup '/backups/solucien-$(date +%F).sqlite'"` (safe while the API runs), copied off-host. [Litestream](https://litestream.io) gives continuous replication to S3-compatible storage.
- Restore: stop the API, replace the file, start the API.
- Test a restore at least once before launch.
- Also back up `SECRETS_ENCRYPTION_KEY` somewhere other than the database backup.

## 5. Pre-launch checklist

- [ ] `https://…/health/ready` is green; HTTPS everywhere; HSTS enabled at your proxy
- [ ] Bootstrap admin password changed; the bootstrap variables removed
- [ ] Real email provider configured and a verification email received
- [ ] GitHub App connected and a real template provisioned end to end
- [ ] Payments: provider enabled, webhook URL registered, a test purchase and refund completed
- [ ] Sandbox provider disabled; `AUTH_MOCK_PROVIDER=false`
- [ ] Branch protection applied; `production` environment has reviewers
- [ ] Backup job running and a restore tested
- [ ] Uptime check on `/health/ready`; log shipping configured (the API logs structured JSON to stdout)
