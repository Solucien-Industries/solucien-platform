# Connecting your GitHub organisation

Templates live in **`Solucien-Industries`**; customer projects are created as **private** repositories. The platform talks to GitHub as a **GitHub App** (short-lived tokens, per-organisation permissions, no personal accounts).

> **Heads-up from setup:** the organisation currently shows only five *public* repositories (`ghidra`, `gods-eye-view`, `otp`, `quick-push`, `security-audit-skill`). If your website/app templates are private repositories they weren't visible when this was built — that's expected. Once the App is installed you can approve them from **Admin → Sources & GitHub → Browse Solucien-Industries**.

## 1. Create the GitHub App (organisation owner)

*Organisation → Settings → Developer settings → GitHub Apps → New GitHub App*

| Setting | Value |
|---|---|
| Name | e.g. `Solucien Provisioner` |
| Homepage URL | your customer site URL |
| Webhook | **Disabled** (not needed) |
| Repository permission: **Contents** | Read & write |
| Repository permission: **Administration** | Read & write *(lets it create new repositories)* |
| Repository permission: **Metadata** | Read-only |
| Where can it be installed | Only on this account |

Generate a **private key** (downloads a `.pem`). Note the **App ID**.

## 2. Install it

*App settings → Install App → Solucien-Industries → **All repositories***.
Choose *All repositories* so the App can read your private template repos **and** push into the new project repositories it creates. Note the **Installation ID** (the number at the end of the installation's settings URL).

## 3. Give the platform the credentials

Either set environment variables:

```
GITHUB_MODE=live
GITHUB_APP_ID=123456
GITHUB_INSTALLATION_ID=7890123
GITHUB_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----"
TEMPLATE_SOURCE_ORG=Solucien-Industries
GITHUB_TARGET_ORG=Solucien-Industries
```

…or leave the key out of the environment and paste it in **Admin → Sources & GitHub → Update credentials** (encrypted with `SECRETS_ENCRYPTION_KEY`, write-only, never shown again). Then click **Test connection**.

### Where should customer repositories go?
By default into the same organisation. **We recommend a separate organisation** (e.g. `Solucien-Customer-Projects`) so customer repos never mix with your source code: create it, install the same App there, and set `GITHUB_TARGET_ORG`.

## 4. Publish your first real template

1. **Admin → Sources & GitHub → Browse Solucien-Industries → Approve** the template repository.
2. **Admin → Templates → New template** → fill the Details tab (name, summary, description, docs link, configuration fields).
3. **Source & versions → Register version** → pick the approved repo and a **tag** (e.g. `v1.0.0`). The tag is resolved to a full commit SHA and stored permanently.
4. Record the automated check results (or have your CI post them), **Submit for review**, then **Approve** and **Publish** with the appropriate roles.

Tag every release in the template repository (`git tag v1.0.0 && git push --tags`). Customers always receive the exact pinned commit — re-pointing a tag does not change what is delivered, and **Verify** on a version warns you if a tag has moved.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| *Connection problem: GitHub responded 404 for the target organisation* | App not installed on `GITHUB_TARGET_ORG` |
| *GitHub refused to create the repository (403/422)* | Missing **Administration: write**, or the repo name exists |
| *Copying the template into the new repository failed* | App lacks read access to the template repo (install on **All repositories**), or the pinned commit was removed by a force-push |
| `Browse` shows no repositories | App not installed on `TEMPLATE_SOURCE_ORG` |
