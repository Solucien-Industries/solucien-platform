import type * as T from '@solucien/types';
import type { PublicConfig } from '@solucien/config';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown, public requestId?: string) { super(message); this.name = 'ApiError'; }
}
export interface Paged<X> { data: X[]; meta: T.PageMeta }
type Q = Record<string, string | number | boolean | undefined | null>;

export interface ClientOptions { baseUrl: string; storageKey?: string; fetchImpl?: typeof fetch }

/** Typed API client. Business rules live on the server; this only transports and types. */
export class ApiClient {
  private token: string | null = null;
  private unauthorized: (() => void) | null = null;
  private f: typeof fetch;
  constructor(private opts: ClientOptions) {
    this.f = opts.fetchImpl ?? ((...a) => fetch(...a));
    try { this.token = opts.storageKey ? globalThis.localStorage?.getItem(opts.storageKey) ?? null : null; } catch { this.token = null; }
  }
  get baseUrl() { return this.opts.baseUrl.replace(/\/$/, ''); }
  getToken() { return this.token; }
  setToken(t: string | null) {
    this.token = t;
    try {
      const key = this.opts.storageKey;
      if (key) { if (t) globalThis.localStorage?.setItem(key, t); else globalThis.localStorage?.removeItem(key); }
    } catch { /* storage unavailable */ }
  }
  onUnauthorized(fn: () => void) { this.unauthorized = fn; }
  assetUrl(id: string | null | undefined) { return id ? `${this.baseUrl}/api/v1/assets/${id}` : null; }
  oauthStartUrl(provider: string, returnTo: string, email?: string) {
    return `${this.baseUrl}/api/v1/auth/oauth/${provider}/start?${new URLSearchParams({ returnTo, ...(email ? { email } : {}) })}`;
  }

  async raw<R>(method: string, path: string, o: { body?: unknown; query?: Q; headers?: Record<string, string> } = {}): Promise<{ data: R; meta?: T.PageMeta }> {
    const qs = o.query ? Object.entries(o.query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]) : [];
    const url = `${this.baseUrl}/api/v1${path}${qs.length ? `?${new URLSearchParams(qs as string[][])}` : ''}`;
    let res: Response;
    try {
      res = await this.f(url, {
        method,
        headers: { ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...o.headers },
        body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
      });
    } catch {
      throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection and try again.');
    }
    const json = (await res.json().catch(() => null)) as any;
    if (!res.ok) {
      if (res.status === 401 && this.token) { this.setToken(null); this.unauthorized?.(); }
      const e = json?.error;
      throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? `Request failed (${res.status})`, e?.details, e?.requestId);
    }
    return { data: json?.data as R, meta: json?.meta };
  }
  private async get<R>(path: string, query?: Q) { return (await this.raw<R>('GET', path, { query })).data; }
  private async send<R>(method: string, path: string, body?: unknown, headers?: Record<string, string>) { return (await this.raw<R>(method, path, { body, headers })).data; }
  private async list<R>(path: string, query?: Q): Promise<Paged<R>> { const r = await this.raw<R[]>('GET', path, { query }); return { data: r.data, meta: r.meta ?? { page: 1, pageSize: r.data.length, total: r.data.length } }; }

  // ----- public config & auth -----
  publicConfig() { return this.get<PublicConfig>('/config/public'); }
  async login(email: string, password: string) { const r = await this.send<T.AuthResult>('POST', '/auth/login', { email, password }); this.setToken(r.token); return r; }
  async register(i: { name: string; email: string; password: string }) { const r = await this.send<T.AuthResult>('POST', '/auth/register', i); this.setToken(r.token); return r; }
  async exchangeOAuthCode(code: string) { const r = await this.send<T.AuthResult>('POST', '/auth/oauth/exchange', { code }); this.setToken(r.token); return r; }
  logout() { return this.send<{ ok: true }>('POST', '/auth/logout'); }
  me() { return this.get<T.SessionUser>('/auth/me'); }
  updateProfile(i: { name: string }) { return this.send<T.SessionUser>('PATCH', '/auth/me', i); }
  verifyEmail(token: string) { return this.send<{ ok: true }>('POST', '/auth/verify-email', { token }); }
  resendVerification() { return this.send<{ ok: true }>('POST', '/auth/resend-verification'); }
  forgotPassword(email: string) { return this.send<{ ok: true }>('POST', '/auth/forgot-password', { email }); }
  resetPassword(token: string, password: string) { return this.send<{ ok: true }>('POST', '/auth/reset-password', { token, password }); }
  changePassword(currentPassword: string, newPassword: string) { return this.send<{ ok: true }>('POST', '/auth/change-password', { currentPassword, newPassword }); }
  sessions() { return this.get<T.SessionInfo[]>('/auth/sessions'); }
  revokeSession(id: string) { return this.send<{ ok: true }>('DELETE', `/auth/sessions/${id}`); }

  // ----- catalogue (customer) -----
  catalogue(q: T.CatalogueQuery) { return this.list<T.TemplateCard>('/templates', q as Q); }
  facets(q?: T.CatalogueQuery) { return this.get<T.Facets>('/templates/facets', q as Q); }
  marketplaceHome() { return this.get<T.MarketplaceHome>('/templates/home'); }
  template(slug: string) { return this.get<T.TemplateDetail>(`/templates/${slug}`); }

  // ----- projects (customer) -----
  createProject(i: T.CreateProjectInput, idempotencyKey: string) { return this.send<T.Project>('POST', '/projects', i, { 'Idempotency-Key': idempotencyKey }); }
  projects(q?: { q?: string; status?: string }) { return this.get<T.Project[]>('/projects', q); }
  project(id: string) { return this.get<T.Project>(`/projects/${id}`); }
  renameProject(id: string, name: string) { return this.send<T.Project>('PATCH', `/projects/${id}`, { name }); }
  updateProjectConfig(id: string, config: Record<string, unknown>) { return this.send<T.Project>('PUT', `/projects/${id}/config`, { config }); }
  retryProject(id: string) { return this.send<T.Project>('POST', `/projects/${id}/retry`); }
  addMember(id: string, email: string, role: 'editor' | 'viewer') { return this.send<T.Project>('POST', `/projects/${id}/members`, { email, role }); }
  removeMember(id: string, userId: string) { return this.send<T.Project>('DELETE', `/projects/${id}/members/${userId}`); }
  archiveProject(id: string, confirmName: string) { return this.send<{ ok: true }>('POST', `/projects/${id}/archive`, { confirmName }); }
  transferProject(id: string, email: string, confirmName: string) { return this.send<{ ok: true }>('POST', `/projects/${id}/transfer`, { email, confirmName }); }

  // ----- notifications -----
  notifications() { return this.get<{ items: T.NotificationDto[]; unread: number }>('/notifications'); }
  markRead(id: string) { return this.send<{ ok: true }>('POST', `/notifications/${id}/read`); }
  markAllRead() { return this.send<{ ok: true }>('POST', '/notifications/read-all'); }

  // ----- payments (customer) -----
  paymentBalance() { return this.get<Array<{ currency: string; balanceMinor: number }>>('/payments/balance'); }
  paymentMethods(currency: string, country?: string) { return this.get<T.PaymentMethodDto[]>('/payments/methods', { currency, country }); }
  quote(i: { lines: Array<{ type: 'credit' | 'template'; amountMinor?: number; quantity?: number; templateId?: string }>; currency: string; promoCode?: string; voucherCode?: string; useCredit?: boolean }) { return this.send<T.Quote>('POST', '/payments/quote', i); }
  checkout(i: { lines: Array<{ type: 'credit' | 'template'; amountMinor?: number; quantity?: number; templateId?: string }>; currency: string; method: string; country?: string; promoCode?: string; voucherCode?: string; useCredit?: boolean }, key: string) { return this.send<T.CheckoutResult>('POST', '/payments/checkout', i, { 'Idempotency-Key': key }); }
  myTransactions() { return this.get<T.TransactionDto[]>('/payments/transactions'); }
  receipt(orderId: string) { return this.get<T.Receipt>(`/payments/orders/${orderId}/receipt`); }
  sandboxSession(ref: string) { return this.get<{ providerRef: string; amountMinor: number; currency: string; method: string; status: string }>(`/payments/sandbox/${ref}`); }
  sandboxComplete(ref: string, outcome: 'success' | 'failure') { return this.send<{ status: string; orderId: string }>('POST', `/payments/sandbox/${ref}/complete`, { outcome }); }

  // ----- admin -----
  dashboard() { return this.get<T.DashboardStats>('/admin/dashboard'); }
  users(q?: { q?: string; role?: string; page?: number }) { return this.list<T.AdminUser>('/admin/users', q); }
  updateUser(id: string, patch: { role?: string; status?: string }) { return this.send<T.AdminUser>('PATCH', `/admin/users/${id}`, patch); }
  roles() { return this.get<{ roles: T.RoleDto[]; permissions: Array<{ id: string; description: string }> }>('/admin/roles'); }
  saveRole(id: string, r: { label: string; description: string; permissions: string[] }) { return this.send<T.RoleDto>('PUT', `/admin/roles/${id}`, r); }
  createRole(r: { id: string; label: string; description: string; permissions: string[] }) { return this.send<T.RoleDto>('POST', '/admin/roles', r); }
  adminConfig() { return this.get<AdminConfig>('/admin/config'); }
  updateAdminConfig(patch: Partial<Pick<AdminConfig, 'modules' | 'brand' | 'auth' | 'regional' | 'payments' | 'categories'>>) { return this.send<AdminConfig>('PATCH', '/admin/config', patch); }
  audit(q?: { entityType?: string; entityId?: string; action?: string; page?: number; pageSize?: number }) { return this.list<T.AuditEvent>('/admin/audit', q); }
  async uploadAsset(file: { filename: string; mime: string; dataBase64: string }) { return this.send<{ id: string; url: string }>('POST', '/admin/assets', file); }

  templateOverview() { return this.get<T.TemplateOverview>('/admin/templates/overview'); }
  adminTemplates(q?: { status?: string; q?: string; page?: number }) { return this.list<T.TemplateListItem>('/admin/templates', q); }
  adminTemplate(id: string) { return this.get<T.AdminTemplate>(`/admin/templates/${id}`); }
  createTemplate(body: Record<string, unknown>) { return this.send<T.AdminTemplate>('POST', '/admin/templates', body); }
  updateTemplate(id: string, patch: Record<string, unknown>) { return this.send<T.AdminTemplate>('PATCH', `/admin/templates/${id}`, patch); }
  addVersion(id: string, body: Record<string, unknown>) { return this.send<T.AdminTemplate>('POST', `/admin/templates/${id}/versions`, body); }
  setChecks(id: string, vid: string, checks: Partial<T.VersionChecks>) { return this.send<T.AdminTemplate>('PUT', `/admin/templates/${id}/versions/${vid}/checks`, checks); }
  validateVersion(id: string, vid: string) { return this.send<{ ok: boolean; messages: string[] }>('POST', `/admin/templates/${id}/versions/${vid}/validate`); }
  transition(id: string, body: { action: T.TemplateAction; versionId?: string; notes?: string }) { return this.send<T.AdminTemplate>('POST', `/admin/templates/${id}/transition`, body); }
  addReview(id: string, body: { decision: 'approve' | 'reject' | 'comment'; notes: string; versionId?: string }) { return this.send<T.AdminTemplate>('POST', `/admin/templates/${id}/reviews`, body); }
  templatePreview(id: string) { return this.get<T.TemplateDetail>(`/admin/templates/${id}/preview`); }

  sources() { return this.get<T.ApprovedSource[]>('/admin/sources'); }
  addSource(body: { org: string; repo: string; description?: string }) { return this.send<T.ApprovedSource>('POST', '/admin/sources', body); }
  removeSource(id: string) { return this.send<{ ok: true }>('DELETE', `/admin/sources/${id}`); }
  githubConnection() { return this.get<T.GithubConnection>('/admin/github/connection'); }
  testGithub() { return this.send<T.GithubConnection>('POST', '/admin/github/connection/test'); }
  saveGithubSecrets(body: { appId: string; installationId: string; privateKey: string }) { return this.send<T.GithubConnection>('PUT', '/admin/github/secrets', body); }
  orgRepositories() { return this.get<{ org: string; mode: 'sandbox' | 'live'; repositories: Array<{ name: string; description: string; private: boolean; isTemplate: boolean; language: string | null; url: string; approved: boolean }> }>('/admin/github/repositories'); }
  releases(sourceId: string) { return this.get<T.ReleaseInfo[]>('/admin/github/releases', { sourceId }); }

  provisioning(q?: { status?: string; page?: number }) { return this.list<T.ProvisioningJob>('/admin/provisioning', q); }
  provisioningSummary() { return this.get<{ total: number; succeeded: number; failed: number; active: number; successRate: number | null; failuresByTemplate: Array<{ templateId: string; name: string; failures: number }> }>('/admin/provisioning/summary'); }
  provisioningJob(id: string) { return this.get<T.ProvisioningJob>(`/admin/provisioning/${id}`); }
  retryJob(id: string) { return this.send<T.ProvisioningJob>('POST', `/admin/provisioning/${id}/retry`); }
  cancelJob(id: string) { return this.send<T.ProvisioningJob>('POST', `/admin/provisioning/${id}/cancel`); }
  adminProjects(q?: { q?: string; status?: string; page?: number }) { return this.list<T.Project>('/admin/projects', q); }
  adminProject(id: string) { return this.get<T.Project & { history: T.ProvisioningJob[]; grants: Array<{ id: string; grantedTo: string; reason: string; expiresAt: string }> }>(`/admin/projects/${id}`); }
  grantAccess(id: string, body: { reason: string; hours: number }) { return this.send<{ expiresAt: string }>('POST', `/admin/projects/${id}/access-grants`, body); }

  adminTransactions(q?: { status?: string; q?: string; page?: number }) { return this.list<T.TransactionDto>('/admin/transactions', q); }
  refund(id: string, body: { amountMinor: number; reason: string }) { return this.send<T.TransactionDto>('POST', `/admin/transactions/${id}/refund`, body); }
  providers() { return this.get<T.ProviderInfo[]>('/admin/payment-providers'); }
  promotions() { return this.get<T.PromotionDto[]>('/admin/promotions'); }
  savePromotion(body: Partial<T.PromotionDto> & { code: string }, id?: string) { return id ? this.send<T.PromotionDto>('PATCH', `/admin/promotions/${id}`, body) : this.send<T.PromotionDto>('POST', '/admin/promotions', body); }
  vouchers() { return this.get<T.VoucherDto[]>('/admin/vouchers'); }
  createVoucher(body: { code?: string; kind: 'gift' | 'credit'; currency: string; amountMinor: number; ownerEmail?: string; expiresAt?: string | null }) { return this.send<T.VoucherDto>('POST', '/admin/vouchers', body); }
}

export interface AdminConfig {
  modules: PublicConfig['modules'];
  brand: PublicConfig['brand'];
  auth: Record<string, boolean>;
  regional: PublicConfig['regional'];
  categories: string[];
  payments: { methods: string[]; providers: Array<{ id: string; enabled: boolean; priority: number }>; feePercent: number; feeFixedMinor: number; taxRatePercent: number };
}

export function getRuntimeApiUrl(): string {
  const w = globalThis as any;
  return (w.__SOLUCIEN__?.apiUrl as string | undefined) || (import.meta as any).env?.VITE_API_URL || 'http://localhost:4000';
}
