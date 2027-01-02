import type { FastifyBaseLogger, FastifyRequest } from 'fastify';
import { Table, type Db } from '@solucien/database';
import type { Env } from '@solucien/config';
import type { PaymentProvider } from '@solucien/payments';
import type { OAuthProvider } from '@solucien/auth/server';
import type { SettingsService } from './services/settings';
import type { SecretsService } from './services/secrets';
import type { AuditService } from './services/audit';
import type { MailService, NotifyService } from './services/notify';
import type { RbacService } from './services/rbac';
import type { SessionService } from './services/sessions';
import type { Provisioner } from './services/provisioner';
import type { JobRunner } from './services/jobs';
import type { TelemetryService } from './services/telemetry';

export interface AuthUser {
  id: string; email: string; name: string; role: string; status: string; emailVerifiedAt: string | null;
  sessionId: string; permissions: string[]; apiKeyScopes?: string[];
}

const J = (...k: string[]) => new Set(k);
export function makeTables(db: Db) {
  return {
    users: new Table(db, 'users'), sessions: new Table(db, 'sessions'), oauthAccounts: new Table(db, 'oauth_accounts'),
    authTokens: new Table(db, 'auth_tokens', J('meta')), roles: new Table(db, 'roles', J('permissions')),
    audit: new Table(db, 'audit_events', J('before', 'after', 'meta')), assets: new Table(db, 'assets'), emails: new Table(db, 'emails'),
    notifications: new Table(db, 'notifications'), sources: new Table(db, 'approved_sources'),
    templates: new Table(db, 'templates', J('tags', 'platforms', 'technologies', 'features', 'requirements', 'screens', 'integrations', 'screenshotAssetIds', 'capabilities', 'configFields', 'requiredEnv', 'externalServices')),
    versions: new Table(db, 'template_versions', J('checks')), reviews: new Table(db, 'template_reviews'), entitlements: new Table(db, 'entitlements'),
    projects: new Table(db, 'projects', J('config', 'checklist')), members: new Table(db, 'project_members'), grants: new Table(db, 'project_access_grants'),
    jobs: new Table(db, 'provisioning_jobs', J('stages')),
    promotions: new Table(db, 'promotions'), redemptions: new Table(db, 'promotion_redemptions'), vouchers: new Table(db, 'vouchers'), voucherLedger: new Table(db, 'voucher_ledger'),
    orders: new Table(db, 'orders', J('lines')), transactions: new Table(db, 'transactions'), refunds: new Table(db, 'refunds'),
    webhookEvents: new Table(db, 'webhook_events'), ledger: new Table(db, 'ledger_entries'),
  };
}
export type Tables = ReturnType<typeof makeTables>;

export interface AppContext {
  env: Env; db: Db; log: FastifyBaseLogger | { info: (...a: any[]) => void; warn: (...a: any[]) => void; error: (...a: any[]) => void };
  t: Tables; settings: SettingsService; secrets: SecretsService; audit: AuditService; mail: MailService; notify: NotifyService;
  rbac: RbacService; sessions: SessionService; providers: PaymentProvider[]; oauth: OAuthProvider[];
  provisioner: Provisioner; jobs: JobRunner; telemetry: TelemetryService;
  authenticate(req: FastifyRequest, optional?: boolean): Promise<AuthUser | null>;
}
