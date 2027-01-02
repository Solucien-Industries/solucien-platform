export interface Migration { id: string; sql: string }

export const MIGRATIONS: Migration[] = [
  {
    id: '0001_core',
    sql: `
CREATE TABLE users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'user', status TEXT NOT NULL DEFAULT 'active', email_verified_at TEXT, avatar_url TEXT,
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until TEXT, last_login_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT, ip TEXT, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE TABLE oauth_accounts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL, email TEXT, created_at TEXT NOT NULL, UNIQUE (provider, provider_user_id)
);
CREATE TABLE auth_tokens (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, type TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL, used_at TEXT, meta_json TEXT, created_at TEXT NOT NULL
);
CREATE TABLE roles (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', permissions_json TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT);
CREATE TABLE secrets (
  key TEXT PRIMARY KEY, ciphertext TEXT NOT NULL, iv TEXT NOT NULL, tag TEXT NOT NULL, hint TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL, updated_by TEXT
);
CREATE TABLE audit_events (
  id TEXT PRIMARY KEY, actor_id TEXT, actor_email TEXT, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT,
  before_json TEXT, after_json TEXT, meta_json TEXT, ip TEXT, created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_entity ON audit_events(entity_type, entity_id);
CREATE INDEX idx_audit_created ON audit_events(created_at);
CREATE TABLE assets (
  id TEXT PRIMARY KEY, filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL,
  data BLOB NOT NULL, created_by TEXT, created_at TEXT NOT NULL
);
CREATE TABLE emails (
  id TEXT PRIMARY KEY, to_address TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL,
  provider TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL
);
CREATE TABLE notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, type TEXT NOT NULL, title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '', link TEXT, read_at TEXT, created_at TEXT NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, created_at);
`,
  },
  {
    id: '0002_marketplace',
    sql: `
CREATE TABLE approved_sources (
  id TEXT PRIMARY KEY, org TEXT NOT NULL COLLATE NOCASE, repo TEXT NOT NULL COLLATE NOCASE, description TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT, created_at TEXT NOT NULL, UNIQUE (org, repo)
);
CREATE TABLE templates (
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '', product_type TEXT NOT NULL DEFAULT 'web_app', industry TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]', platforms_json TEXT NOT NULL DEFAULT '[]', technologies_json TEXT NOT NULL DEFAULT '[]',
  features_json TEXT NOT NULL DEFAULT '[]', requirements_json TEXT NOT NULL DEFAULT '[]', screens_json TEXT NOT NULL DEFAULT '[]',
  integrations_json TEXT NOT NULL DEFAULT '[]', limitations TEXT NOT NULL DEFAULT '', docs_url TEXT, demo_url TEXT,
  thumbnail_asset_id TEXT, thumbnail_style TEXT NOT NULL DEFAULT 'web_app', accent TEXT NOT NULL DEFAULT '#1F4FD8',
  screenshot_asset_ids_json TEXT NOT NULL DEFAULT '[]', capabilities_json TEXT NOT NULL,
  config_fields_json TEXT NOT NULL DEFAULT '[]', required_env_json TEXT NOT NULL DEFAULT '[]', external_services_json TEXT NOT NULL DEFAULT '[]',
  access TEXT NOT NULL DEFAULT 'free', price_cents INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'USD',
  complexity TEXT NOT NULL DEFAULT 'standard', status TEXT NOT NULL DEFAULT 'draft', visibility TEXT NOT NULL DEFAULT 'public',
  featured INTEGER NOT NULL DEFAULT 0, owner_id TEXT, source_id TEXT, current_version_id TEXT, review_notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, published_at TEXT
);
CREATE INDEX idx_templates_status ON templates(status);
CREATE TABLE template_versions (
  id TEXT PRIMARY KEY, template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE, version TEXT NOT NULL,
  ref_type TEXT NOT NULL, ref TEXT NOT NULL, commit_sha TEXT NOT NULL, source_org TEXT NOT NULL, source_repo TEXT NOT NULL,
  release_notes TEXT NOT NULL DEFAULT '', compatibility TEXT NOT NULL DEFAULT '', breaking_changes TEXT NOT NULL DEFAULT '',
  checks_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', created_by TEXT, approved_by TEXT,
  created_at TEXT NOT NULL, approved_at TEXT, published_at TEXT, UNIQUE (template_id, version)
);
-- Pinned references are immutable once registered.
CREATE TRIGGER template_versions_immutable BEFORE UPDATE OF ref_type, ref, commit_sha, source_org, source_repo, version ON template_versions
BEGIN SELECT RAISE(ABORT, 'template version source is immutable'); END;
CREATE TABLE template_reviews (
  id TEXT PRIMARY KEY, template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE, version_id TEXT,
  reviewer_id TEXT NOT NULL, decision TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE entitlements (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, template_id TEXT NOT NULL REFERENCES templates(id),
  order_id TEXT, created_at TEXT NOT NULL, UNIQUE (user_id, template_id)
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, template_id TEXT NOT NULL REFERENCES templates(id),
  template_version_id TEXT NOT NULL REFERENCES template_versions(id), version_label TEXT NOT NULL, commit_sha TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'provisioning', repo_name TEXT NOT NULL UNIQUE, repo_url TEXT, repo_full_name TEXT, mode TEXT NOT NULL DEFAULT 'sandbox',
  config_json TEXT NOT NULL DEFAULT '{}', idempotency_key TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_activity_at TEXT NOT NULL,
  UNIQUE (owner_id, idempotency_key)
);
CREATE INDEX idx_projects_owner ON projects(owner_id);
CREATE TABLE project_members (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL, added_by TEXT, added_at TEXT NOT NULL, PRIMARY KEY (project_id, user_id)
);
CREATE TABLE project_access_grants (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, granted_to TEXT NOT NULL, granted_by TEXT NOT NULL,
  reason TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE provisioning_jobs (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'queued',
  stage TEXT NOT NULL DEFAULT 'validate', stages_json TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, error_code TEXT, error_message TEXT,
  initiated_by TEXT, cancel_requested INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, started_at TEXT, finished_at TEXT
);
CREATE INDEX idx_jobs_status ON provisioning_jobs(status);
`,
  },
  {
    id: '0003_commerce',
    sql: `
CREATE TABLE promotions (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE COLLATE NOCASE, label TEXT NOT NULL, type TEXT NOT NULL, value INTEGER NOT NULL, currency TEXT,
  min_spend_minor INTEGER NOT NULL DEFAULT 0, max_discount_minor INTEGER, starts_at TEXT, expires_at TEXT, max_redemptions INTEGER,
  per_user_limit INTEGER, stackable INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, new_customers_only INTEGER NOT NULL DEFAULT 0,
  created_by TEXT, created_at TEXT NOT NULL
);
CREATE TABLE promotion_redemptions (
  id TEXT PRIMARY KEY, promotion_id TEXT NOT NULL REFERENCES promotions(id), user_id TEXT NOT NULL, order_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'reserved', created_at TEXT NOT NULL
);
CREATE INDEX idx_redemptions_promo ON promotion_redemptions(promotion_id);
CREATE TABLE vouchers (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE COLLATE NOCASE, kind TEXT NOT NULL, currency TEXT NOT NULL, initial_minor INTEGER NOT NULL,
  balance_minor INTEGER NOT NULL, owner_id TEXT, expires_at TEXT, status TEXT NOT NULL DEFAULT 'active', created_by TEXT, created_at TEXT NOT NULL,
  CHECK (balance_minor >= 0)
);
CREATE TABLE voucher_ledger (
  id TEXT PRIMARY KEY, voucher_id TEXT NOT NULL REFERENCES vouchers(id), delta_minor INTEGER NOT NULL, kind TEXT NOT NULL,
  order_id TEXT, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE orders (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), currency TEXT NOT NULL, subtotal_minor INTEGER NOT NULL, discount_minor INTEGER NOT NULL,
  fee_minor INTEGER NOT NULL, tax_minor INTEGER NOT NULL, voucher_minor INTEGER NOT NULL, total_minor INTEGER NOT NULL, status TEXT NOT NULL,
  promo_code TEXT, voucher_code TEXT, lines_json TEXT NOT NULL, receipt_number TEXT, idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (user_id, idempotency_key)
);
CREATE TABLE transactions (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), user_id TEXT NOT NULL, provider TEXT NOT NULL, method TEXT NOT NULL,
  amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL, provider_ref TEXT UNIQUE, redirect_url TEXT, refunded_minor INTEGER NOT NULL DEFAULT 0,
  failure_reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE refunds (
  id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL REFERENCES transactions(id), amount_minor INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '',
  provider_ref TEXT, status TEXT NOT NULL, created_by TEXT, created_at TEXT NOT NULL
);
CREATE TABLE webhook_events (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL, event_id TEXT NOT NULL, received_at TEXT NOT NULL, UNIQUE (provider, event_id)
);
CREATE TABLE ledger_entries (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, transaction_id TEXT, order_id TEXT, amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, created_at TEXT NOT NULL
);
`,
  },
  {
    id: '0004_receipt_unique',
    sql: `
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_receipt ON orders(receipt_number) WHERE receipt_number IS NOT NULL;
`,
  },
  {
    id: '0005_indexes',
    sql: `
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires ON auth_tokens(expires_at);
CREATE INDEX IF NOT EXISTS idx_emails_to_created ON emails(to_address, created_at);
CREATE INDEX IF NOT EXISTS idx_template_versions_tpl_status ON template_versions(template_id, status);
CREATE INDEX IF NOT EXISTS idx_template_reviews_tpl ON template_reviews(template_id, created_at);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members(user_id);
CREATE INDEX IF NOT EXISTS idx_project_grants_lookup ON project_access_grants(project_id, granted_to, expires_at);
CREATE INDEX IF NOT EXISTS idx_jobs_project_created ON provisioning_jobs(project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_redemptions_order ON promotion_redemptions(order_id);
CREATE INDEX IF NOT EXISTS idx_vouchers_owner_lookup ON vouchers(owner_id, kind, currency);
CREATE INDEX IF NOT EXISTS idx_voucher_ledger_voucher ON voucher_ledger(voucher_id);
CREATE INDEX IF NOT EXISTS idx_orders_user_status ON orders(user_id, status);
CREATE INDEX IF NOT EXISTS idx_transactions_order ON transactions(order_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON transactions(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_transactions_status_currency ON transactions(status, currency);
CREATE INDEX IF NOT EXISTS idx_refunds_provider_ref ON refunds(provider_ref);
CREATE INDEX IF NOT EXISTS idx_refunds_tx ON refunds(transaction_id);
CREATE INDEX IF NOT EXISTS idx_webhook_events_received ON webhook_events(received_at);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx ON ledger_entries(transaction_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_order ON ledger_entries(order_id);
`,
  },
  {
    id: '0006_launch_readiness',
    sql: `
ALTER TABLE users ADD COLUMN totp_secret_enc TEXT;
ALTER TABLE users ADD COLUMN totp_enabled_at TEXT;
ALTER TABLE users ADD COLUMN totp_recovery_hashes_json TEXT;
ALTER TABLE users ADD COLUMN deleted_at TEXT;
ALTER TABLE users ADD COLUMN locale TEXT NOT NULL DEFAULT 'en';
ALTER TABLE users ADD COLUMN referral_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code ON users(referral_code) WHERE referral_code IS NOT NULL;

ALTER TABLE projects ADD COLUMN github_username TEXT;
ALTER TABLE projects ADD COLUMN team_id TEXT;

CREATE TABLE IF NOT EXISTS project_upgrades (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  from_version_id TEXT NOT NULL,
  to_version_id TEXT NOT NULL REFERENCES template_versions(id),
  to_version_label TEXT NOT NULL,
  to_commit_sha TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  pr_number INTEGER,
  pr_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  error_message TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, to_version_id)
);
CREATE INDEX IF NOT EXISTS idx_project_upgrades_project ON project_upgrades(project_id, created_at);

CREATE TABLE IF NOT EXISTS error_events (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL DEFAULT 'error',
  code TEXT NOT NULL,
  message TEXT NOT NULL,
  route TEXT,
  method TEXT,
  status_code INTEGER,
  request_id TEXT,
  user_id TEXT,
  stack_excerpt TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_error_events_created ON error_events(created_at);
`,
  },
  {
    id: '0007_growth_and_platform',
    sql: `
CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'ZAR',
  price_minor INTEGER NOT NULL,
  interval TEXT NOT NULL DEFAULT 'month',
  included_seats INTEGER NOT NULL DEFAULT 1,
  seat_price_minor INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL REFERENCES users(id),
  max_seats INTEGER NOT NULL DEFAULT 5,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_teams_owner ON teams(owner_id);

CREATE TABLE IF NOT EXISTS team_members (
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  added_at TEXT NOT NULL,
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_team_members_user ON team_members(user_id);

CREATE TABLE IF NOT EXISTS team_invites (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE,
  role TEXT NOT NULL DEFAULT 'member',
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id TEXT REFERENCES teams(id) ON DELETE SET NULL,
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
  status TEXT NOT NULL DEFAULT 'active',
  seat_count INTEGER NOT NULL DEFAULT 1,
  current_period_start TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  provider TEXT NOT NULL DEFAULT 'sandbox',
  provider_ref TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id, status);

CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  template_id TEXT,
  project_id TEXT,
  user_id TEXT,
  session_key TEXT,
  meta_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_analytics_events_type_created ON analytics_events(event_type, created_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_tpl ON analytics_events(template_id, event_type);

CREATE TABLE IF NOT EXISTS template_public_reviews (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (template_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_tpl_pub_reviews_tpl ON template_public_reviews(template_id, created_at);

CREATE TABLE IF NOT EXISTS template_favorites (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, template_id)
);
CREATE INDEX IF NOT EXISTS idx_tpl_favorites_tpl ON template_favorites(template_id);

CREATE TABLE IF NOT EXISTS sales_leads (
  id TEXT PRIMARY KEY,
  template_id TEXT REFERENCES templates(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  company TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  quoted_amount_minor INTEGER,
  currency TEXT NOT NULL DEFAULT 'ZAR',
  follow_up_at TEXT,
  assigned_to TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sales_leads_status ON sales_leads(status, created_at);

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  referrer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referred_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reward_minor INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'ZAR',
  order_id TEXT,
  created_at TEXT NOT NULL,
  rewarded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_id);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'open',
  assigned_to TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tickets_user ON support_tickets(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON support_tickets(status, updated_at);

CREATE TABLE IF NOT EXISTS ticket_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id),
  is_staff INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket ON ticket_messages(ticket_id, created_at);

CREATE TABLE IF NOT EXISTS help_articles (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  body TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  tone TEXT NOT NULL DEFAULT 'info',
  audience TEXT NOT NULL DEFAULT 'all',
  starts_at TEXT,
  expires_at TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS announcement_dismissals (
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dismissed_at TEXT NOT NULL,
  PRIMARY KEY (announcement_id, user_id)
);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  last_used_at TEXT,
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);

CREATE TABLE IF NOT EXISTS outbound_webhooks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  events_json TEXT NOT NULL DEFAULT '[]',
  secret_enc TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  failure_count INTEGER NOT NULL DEFAULT 0,
  last_delivery_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbound_webhooks_user ON outbound_webhooks(user_id);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL REFERENCES outbound_webhooks(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status_code INTEGER,
  ok INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  attempted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_wh ON webhook_deliveries(webhook_id, attempted_at);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, endpoint)
);
CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);
`,
  },
  {
    id: '0008_customer_polish',
    sql: `
ALTER TABLE projects ADD COLUMN checklist_json TEXT NOT NULL DEFAULT '{}';
`,
  },
  {
    id: '0009_studio_features',
    sql: `
CREATE TABLE IF NOT EXISTS brand_kits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id TEXT REFERENCES teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  primary_color TEXT NOT NULL DEFAULT '#A70B18',
  accent_color TEXT NOT NULL DEFAULT '#1F4FD8',
  font_pairing TEXT NOT NULL DEFAULT 'inter',
  tagline TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  logo_asset_id TEXT,
  socials_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_brand_kits_user ON brand_kits(user_id);

CREATE TABLE IF NOT EXISTS favorite_collections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#1F4FD8',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fav_collections_user ON favorite_collections(user_id);

CREATE TABLE IF NOT EXISTS favorite_collection_items (
  collection_id TEXT NOT NULL REFERENCES favorite_collections(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL,
  PRIMARY KEY (collection_id, template_id)
);

CREATE TABLE IF NOT EXISTS project_snapshots (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_proj_snapshots_project ON project_snapshots(project_id, created_at);

CREATE TABLE IF NOT EXISTS preview_shares (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  sections_json TEXT NOT NULL DEFAULT '[]',
  preset_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_shares_user ON preview_shares(user_id);

CREATE TABLE IF NOT EXISTS preview_comments (
  id TEXT PRIMARY KEY,
  share_id TEXT NOT NULL REFERENCES preview_shares(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  body TEXT NOT NULL,
  pin_x REAL,
  pin_y REAL,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_comments_share ON preview_comments(share_id, created_at);
`,
  },
];
