import type { Permission } from '@solucien/permissions';
export type { Permission };

export interface PageMeta { page: number; pageSize: number; total: number }
export interface ApiSuccess<T> { data: T; meta?: PageMeta }
export interface ApiErrorBody { error: { code: string; message: string; details?: unknown; requestId?: string } }

// ---------- Auth & users ----------
export interface SessionUser {
  id: string; email: string; name: string; role: string; status: 'active' | 'suspended';
  emailVerified: boolean; permissions: string[]; avatarUrl: string | null; createdAt: string;
  mfaEnabled?: boolean; locale?: 'en' | 'af' | 'fr'; referralCode?: string | null;
}
export interface AuthResult { token: string; expiresAt: string; user: SessionUser; mfaRequired?: false }
export interface MfaChallengeResult { mfaRequired: true; challengeToken: string; user: { email: string; name: string } }
export interface MfaStatus { enabled: boolean; enabledAt: string | null; recoveryCodesRemaining: number; requiredForStaff: boolean }
export interface MfaSetupResult { secret: string; otpauthUri: string; issuer: string; account: string }
export interface SessionInfo { id: string; userAgent: string | null; ip: string | null; createdAt: string; lastSeenAt: string; current: boolean }
export interface AdminUser {
  id: string; email: string; name: string; role: string; status: string; emailVerifiedAt: string | null;
  lastLoginAt: string | null; createdAt: string; projectCount?: number;
}
export interface RoleDto { id: string; label: string; description: string; permissions: string[]; isSystem: boolean; userCount?: number }

// ---------- Catalogue ----------
export type TemplateStatus = 'draft' | 'in_review' | 'approved' | 'published' | 'deprecated' | 'archived';
export type VersionStatus = 'draft' | 'in_review' | 'approved' | 'published' | 'superseded' | 'deprecated';
export type ProductType = 'website' | 'web_app' | 'mobile_app' | 'system' | 'api' | 'other';
export type AccessModel = 'free' | 'paid' | 'contact';
export type Complexity = 'starter' | 'standard' | 'advanced';
export type CheckState = 'pending' | 'passed' | 'failed';

export interface ConfigField { key: string; label: string; type: 'text' | 'select' | 'boolean' | 'color' | 'url'; required: boolean; placeholder?: string; options?: string[]; help?: string }
export interface IntegrationInfo { name: string; requiresCredentials: boolean; note?: string }
export interface EnvVarInfo { name: string; description: string; secret: boolean }
export interface Capabilities { branding: boolean; content: boolean; modules: boolean; visualEditor: boolean; repository: boolean }
export interface VersionChecks { ci: CheckState; security: CheckState; dependencies: CheckState; docs: CheckState; license: CheckState }

export interface TemplateVersion {
  id: string; templateId: string; version: string; refType: 'tag' | 'commit'; ref: string; commitSha: string;
  sourceOrg: string; sourceRepo: string; releaseNotes: string; compatibility: string; breakingChanges: string;
  checks: VersionChecks; status: VersionStatus; createdBy: string | null; approvedBy: string | null;
  createdAt: string; approvedAt: string | null; publishedAt: string | null;
}

export interface TemplateCard {
  id: string; slug: string; name: string; summary: string; category: string; productType: ProductType; industry: string;
  tags: string[]; platforms: string[]; technologies: string[]; features: string[];
  thumbnailAssetId: string | null; thumbnailStyle: string; accent: string; access: AccessModel; priceCents: number; currency: string;
  complexity: Complexity; version: string | null; publishedAt: string | null; featured: boolean;
  sourceOrg?: string | null; sourceRepo?: string | null; docsUrl?: string | null;
  ratingAverage?: number | null; ratingCount?: number;
}
export interface TemplateDetail extends TemplateCard {
  description: string; requirements: string[]; screens: string[]; integrations: IntegrationInfo[]; limitations: string;
  docsUrl: string | null; demoUrl: string | null; screenshotAssetIds: string[]; capabilities: Capabilities;
  configFields: ConfigField[]; requiredEnv: EnvVarInfo[]; externalServices: string[];
  versionInfo: { version: string; releasedAt: string | null; notes: string; compatibility: string; breakingChanges: string } | null;
  entitled?: boolean;
}
export interface Facets {
  categories: Array<{ value: string; count: number }>; productTypes: Array<{ value: string; count: number }>;
  industries: Array<{ value: string; count: number }>; platforms: Array<{ value: string; count: number }>;
  technologies: Array<{ value: string; count: number }>; features: Array<{ value: string; count: number }>;
  access: Array<{ value: string; count: number }>;
}
export interface MarketplaceHome { featured: TemplateCard[]; recent: TemplateCard[]; repositories?: TemplateCard[]; categories: Array<{ value: string; count: number }> }
export interface CatalogueQuery { q?: string; category?: string; productType?: string; industry?: string; platform?: string; technology?: string; feature?: string; access?: string; sourceOrg?: string; sort?: 'relevance' | 'newest' | 'name'; page?: number; pageSize?: number }

export interface ReadinessCheck { key: string; label: string; ok: boolean; detail?: string }
export interface AdminTemplate extends TemplateDetail {
  status: TemplateStatus; ownerId: string | null; ownerName?: string | null; sourceId: string | null; currentVersionId: string | null;
  reviewNotes: string; createdAt: string; updatedAt: string; visibility: 'public' | 'hidden';
  versions: TemplateVersion[]; readiness: ReadinessCheck[]; reviews: TemplateReview[];
}
export interface TemplateReview { id: string; templateId: string; versionId: string | null; reviewerId: string; reviewerName?: string; decision: 'approve' | 'reject' | 'comment'; notes: string; createdAt: string }
export interface TemplateListItem {
  id: string; slug: string; name: string; category: string; productType: ProductType; status: TemplateStatus; version: string | null;
  updatedAt: string; ownerName: string | null; thumbnailAssetId: string | null; thumbnailStyle: string; accent: string; featured: boolean;
}
export interface TemplateOverview {
  counts: Record<TemplateStatus, number>; total: number; awaitingReview: number;
  recentChanges: AuditEvent[]; provisioning: { total: number; succeeded: number; failed: number; active: number };
}
export type TemplateAction = 'submit' | 'approve' | 'reject' | 'publish' | 'unpublish' | 'deprecate' | 'archive' | 'restore';

export interface ApprovedSource { id: string; org: string; repo: string; description: string; active: boolean; createdAt: string }
export interface GithubConnection {
  mode: 'sandbox' | 'live'; healthy: boolean; checkedAt: string; message: string;
  appId: string | null; installationId: string | null; privateKeyConfigured: boolean; targetOrg: string; rateLimitRemaining?: number | null;
}
export interface ReleaseInfo { tag: string; commitSha: string; name: string; publishedAt: string | null }

// ---------- Projects ----------
export type ProjectStatus = 'provisioning' | 'ready' | 'failed' | 'cancelled' | 'archived';
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
export interface JobStage { key: string; label: string; status: 'pending' | 'running' | 'done' | 'failed' | 'skipped'; startedAt?: string; finishedAt?: string }
export interface ProvisioningJob {
  id: string; projectId: string; status: JobStatus; stage: string; stages: JobStage[]; attempts: number;
  errorCode: string | null; errorMessage: string | null; initiatedBy: string | null; createdAt: string; updatedAt: string; startedAt: string | null; finishedAt: string | null;
  projectName?: string; templateName?: string; ownerEmail?: string;
}
export interface Project {
  id: string; name: string; ownerId: string; ownerName?: string; ownerEmail?: string; templateId: string; templateName: string; templateSlug: string;
  templateVersionId: string; versionLabel: string; commitSha: string; status: ProjectStatus; repoUrl: string | null; repoFullName: string | null;
  mode: 'sandbox' | 'live'; githubUsername?: string | null; teamId?: string | null;
  createdAt: string; updatedAt: string; lastActivityAt: string; myRole: 'owner' | 'editor' | 'viewer';
  config?: Record<string, unknown>; configRedacted?: boolean; checklist?: Record<string, boolean>; accent?: string; thumbnailStyle?: string; thumbnailAssetId?: string | null;
  job?: ProvisioningJob | null; members?: ProjectMember[];
}
export interface ProjectMember { userId: string; email: string; name: string; role: 'editor' | 'viewer'; addedAt: string }
export interface CreateProjectInput { templateSlug: string; name: string; githubUsername?: string; teamId?: string; config?: Record<string, unknown> }
export interface ProjectUpgradeDto {
  id: string; projectId: string; fromVersionId: string; toVersionId: string; toVersionLabel: string; toCommitSha: string;
  branchName: string; prNumber: number | null; prUrl: string | null; status: 'pending' | 'pr_open' | 'failed';
  errorMessage: string | null; createdAt: string; updatedAt: string;
}
export interface AvailableUpgradeInfo {
  currentVersion: string;
  latestVersion: { id: string; version: string; commitSha: string; releaseNotes: string; breakingChanges: string; publishedAt: string | null } | null;
  upgrades: ProjectUpgradeDto[];
}
export interface DeployLinkDto { provider: 'vercel' | 'netlify' | 'render' | 'cloudflare'; label: string; description: string; url: string }

// ---------- Notifications ----------
export interface NotificationDto { id: string; type: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }

// ---------- Audit ----------
export interface AuditEvent {
  id: string; actorId: string | null; actorEmail: string | null; action: string; entityType: string; entityId: string | null;
  before: unknown; after: unknown; meta: unknown; ip: string | null; createdAt: string;
}

// ---------- Payments & promotions ----------
export interface PaymentMethodDto { id: string; label: string; description: string; providers: string[] }
export interface QuoteLine { type: 'credit' | 'template' | 'custom'; label: string; amountMinor: number; quantity: number; templateId?: string }
export interface Quote {
  currency: string; subtotalMinor: number; discountMinor: number; feeMinor: number; taxMinor: number; voucherMinor: number; totalMinor: number;
  promoCode: string | null; promoError: string | null; voucherCode: string | null; voucherError: string | null; lines: QuoteLine[];
}
export type TransactionStatus = 'created' | 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'partially_refunded' | 'refunded';
export interface TransactionDto {
  id: string; orderId: string; userId: string; userEmail?: string; provider: string; method: string; amountMinor: number; currency: string;
  status: TransactionStatus; providerRef: string | null; refundedMinor: number; failureReason: string | null; createdAt: string; updatedAt: string;
}
export interface CheckoutResult { orderId: string; transaction: TransactionDto | null; status: 'paid' | 'pending' | 'failed'; redirectUrl: string | null; quote: Quote }
export interface Receipt {
  number: string; orderId: string; issuedAt: string; customer: { name: string; email: string }; currency: string; lines: QuoteLine[];
  subtotalMinor: number; discountMinor: number; feeMinor: number; taxMinor: number; voucherMinor: number; totalMinor: number; method: string | null; status: string;
}
export interface PromotionDto {
  id: string; code: string; label: string; type: 'percent' | 'fixed'; value: number; currency: string | null; minSpendMinor: number; maxDiscountMinor: number | null;
  startsAt: string | null; expiresAt: string | null; maxRedemptions: number | null; perUserLimit: number | null; stackable: boolean; active: boolean;
  newCustomersOnly: boolean; redemptions: number; createdAt: string;
}
export interface VoucherDto { id: string; code: string; kind: 'gift' | 'credit'; currency: string; initialMinor: number; balanceMinor: number; ownerEmail: string | null; expiresAt: string | null; status: 'active' | 'depleted' | 'expired' | 'disabled'; createdAt: string }
export interface ProviderInfo { id: string; name: string; implemented: boolean; enabled: boolean; priority: number; configured: boolean; methods: string[]; currencies: string[]; refunds: boolean }

// ---------- Admin analytics ----------
export interface SeriesPoint { date: string; value: number }
export interface DashboardStats {
  users: number; customers: number; templates: Record<string, number>; projects: number; activeProvisioning: number;
  provisioningSuccessRate: number | null; revenueMinor: number; transactions: number;
  signups: SeriesPoint[]; projectsByDay: SeriesPoint[]; revenueByDay: SeriesPoint[];
  topTemplates: Array<{ id: string; name: string; projects: number }>;
  repeatedFailures: Array<{ templateId: string; name: string; failures: number }>;
}

// ---------- Subscriptions & teams ----------
export interface SubscriptionPlanDto { id: string; slug: string; name: string; description: string; currency: string; priceMinor: number; interval: 'month' | 'year'; includedSeats: number; seatPriceMinor: number; active: boolean }
export interface SubscriptionDto { id: string; userId: string; teamId: string | null; planId: string; planName?: string; status: 'active' | 'cancelled' | 'past_due'; seatCount: number; currentPeriodStart: string; currentPeriodEnd: string; cancelAtPeriodEnd: boolean; createdAt: string }
export interface TeamMemberDto { userId: string; email: string; name: string; role: 'owner' | 'admin' | 'member'; addedAt: string }
export interface TeamDto { id: string; name: string; slug: string; ownerId: string; maxSeats: number; myRole: 'owner' | 'admin' | 'member'; memberCount: number; members?: TeamMemberDto[]; createdAt: string }

// ---------- Funnel analytics & monitoring ----------
export interface FunnelRow { templateId: string; name: string; slug: string; views: number; starts: number; ready: number; failed: number; startRate: number; completionRate: number }
export interface FunnelAnalytics { totals: { views: number; starts: number; ready: number; failed: number; startRate: number; completionRate: number }; byTemplate: FunnelRow[] }
export interface ErrorEventDto { id: string; level: string; code: string; message: string; route: string | null; method: string | null; statusCode: number | null; requestId: string | null; createdAt: string }
export interface MonitoringStats {
  requestsTotal: number; errors5xxTotal: number; uptimeSeconds: number;
  latencyMs: { p50: number; p95: number; p99: number; samples: number };
  sentryConfigured: boolean; otelConfigured: boolean; recentErrors: ErrorEventDto[];
}

// ---------- Reviews, favourites & leads ----------
export interface PublicReviewDto { id: string; templateId: string; userId: string; authorName: string; rating: number; title: string; body: string; createdAt: string; updatedAt: string }
export interface TemplateReviewsSummary { average: number | null; count: number; items: PublicReviewDto[] }
export interface SalesLeadDto {
  id: string; templateId: string | null; templateName?: string | null; name: string; email: string; company: string; phone: string;
  message: string; status: 'new' | 'contacted' | 'quoted' | 'won' | 'lost'; quotedAmountMinor: number | null; currency: string;
  followUpAt: string | null; assignedTo: string | null; notes: string; createdAt: string; updatedAt: string;
}

// ---------- Referrals ----------
export interface ReferralSummary { code: string; totalInvited: number; rewardedCount: number; earnedMinor: number; currency: string; referrals: Array<{ id: string; status: string; rewardMinor: number; currency: string; createdAt: string; rewardedAt: string | null }> }

// ---------- Support, help & announcements ----------
export interface TicketMessageDto { id: string; ticketId: string; authorId: string; authorName?: string; isStaff: boolean; body: string; createdAt: string }
export interface SupportTicketDto { id: string; userId: string; userEmail?: string; userName?: string; subject: string; category: string; priority: 'low' | 'normal' | 'high'; status: 'open' | 'pending' | 'resolved' | 'closed'; assignedTo: string | null; createdAt: string; updatedAt: string; messages?: TicketMessageDto[] }
export interface HelpArticleDto { id: string; slug: string; title: string; category: string; body: string; published: boolean; sortOrder: number; createdAt: string; updatedAt: string }
export interface AnnouncementDto { id: string; title: string; body: string; tone: 'info' | 'success' | 'warning'; audience: 'all' | 'customers' | 'staff'; startsAt: string | null; expiresAt: string | null; active: boolean; createdAt: string }

// ---------- API keys & outbound webhooks ----------
export interface ApiKeyDto { id: string; name: string; keyPrefix: string; scopes: string[]; lastUsedAt: string | null; expiresAt: string | null; revokedAt: string | null; createdAt: string }
export interface CreatedApiKey extends ApiKeyDto { key: string }
export interface OutboundWebhookDto { id: string; url: string; events: string[]; active: boolean; failureCount: number; lastDeliveryAt: string | null; createdAt: string }
export interface WebhookDeliveryDto { id: string; webhookId: string; eventType: string; statusCode: number | null; ok: boolean; error: string | null; attemptedAt: string }

// ---------- Studio features (Canva-inspired) ----------
export type FontPairingId = 'inter' | 'editorial' | 'modern' | 'mono';
export interface BrandKitDto {
  id: string; userId: string; teamId: string | null; name: string;
  primaryColor: string; accentColor: string; fontPairing: FontPairingId;
  tagline: string; contactEmail: string; phone: string; address: string;
  logoAssetId: string | null; socials: Record<string, string>; updatedAt: string;
}
export interface FavoriteCollectionDto { id: string; name: string; color: string; templateIds: string[]; createdAt: string }
export interface ProjectSnapshotDto { id: string; projectId: string; label: string; config: Record<string, string | boolean>; createdByName?: string | null; createdAt: string }
export interface StudioSectionConfig { id: string; label: string; visible: boolean }
export interface PreviewCommentDto { id: string; shareId: string; authorName: string; body: string; pinX: number | null; pinY: number | null; resolved: boolean; createdAt: string }
export interface PreviewShareDto {
  id: string; token: string; templateId: string; templateSlug?: string; templateName?: string;
  title: string; config: Record<string, string | boolean>; sections: StudioSectionConfig[];
  presetId: string | null; expiresAt: string; createdAt: string; commentCount?: number;
}
export interface PublicPreviewDto {
  share: PreviewShareDto;
  template: { id: string; slug: string; name: string; summary: string; category: string; thumbnailStyle: string; thumbnailAssetId: string | null; accent: string; version: string | null; technologies: string[]; features: string[] };
  comments: PreviewCommentDto[];
}
