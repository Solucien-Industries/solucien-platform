#!/usr/bin/env bash
# Applies the main-branch ruleset. Requires the GitHub CLI authenticated with admin rights on the repo.
#   ./scripts/apply-branch-protection.sh Solucien-Industries/your-repo
set -euo pipefail
REPO="${1:?usage: $0 <owner/repo>}"
gh api -X POST "repos/${REPO}/rulesets" --input .github/rulesets/main.json >/dev/null
echo "Ruleset 'main-protection' applied to ${REPO}."
echo "Also create GitHub Environments 'staging' and 'production' (add required reviewers to production) and set the DEPLOY_HOOK_* secrets."
