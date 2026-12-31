import { createHash, createSign } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sleep } from '@solucien/utils';
import type { GithubConnection, ReleaseInfo } from '@solucien/types';
import type { Env } from '@solucien/config';

const run = promisify(execFile);

export class ProvisionError extends Error { constructor(public code: string, message: string) { super(message); } }

export interface RepoInput {
  projectId: string; repoName: string; projectName: string; templateName: string; version: string;
  org: string; repo: string; commitSha: string; attempt: number; config: Record<string, unknown>;
}
export interface OrgRepo { name: string; description: string; private: boolean; archived: boolean; isTemplate: boolean; language: string | null; url: string; defaultBranch: string }
export interface Provisioner {
  mode: 'sandbox' | 'live';
  /** Repositories in an organisation, so admins can approve real template sources without typing names. */
  listOrgRepos(org: string): Promise<OrgRepo[]>;
  health(): Promise<GithubConnection>;
  listReleases(org: string, repo: string): Promise<ReleaseInfo[]>;
  /** Resolves a tag or commit to an immutable commit SHA. */
  resolveRef(org: string, repo: string, refType: 'tag' | 'commit', ref: string): Promise<string>;
  /** Clear any cached credentials after secrets are rotated. */
  invalidateToken?(): void;
  /** Each step below MUST be idempotent: a retry must never create duplicates. */
  createRepository(i: RepoInput, signal?: AbortSignal): Promise<{ url: string; fullName: string }>;
  pushTemplate(i: RepoInput, signal?: AbortSignal): Promise<void>;
  applyConfiguration(i: RepoInput, signal?: AbortSignal): Promise<void>;
}

export const projectManifest = (i: RepoInput) => JSON.stringify({
  projectId: i.projectId, name: i.projectName, template: { name: i.templateName, version: i.version, source: `${i.org}/${i.repo}`, commit: i.commitSha }, configuration: i.config,
}, null, 2) + '\n';

const fakeSha = (s: string) => createHash('sha1').update(s).digest('hex');

/**
 * Sandbox provisioner: exercises the full pipeline (stages, persistence, retries, notifications) without touching GitHub.
 * Repository URLs it returns are NOT real repositories. Projects are flagged `mode: sandbox` and the UI says so.
 */
export class SandboxProvisioner implements Provisioner {
  mode = 'sandbox' as const;
  constructor(private env: Env) {}
  private delay() { return this.env.SANDBOX_STAGE_DELAY_MS > 0 ? sleep(this.env.SANDBOX_STAGE_DELAY_MS) : Promise.resolve(); }
  async health(): Promise<GithubConnection> {
    return { mode: 'sandbox', healthy: true, checkedAt: new Date().toISOString(), message: 'Sandbox mode: no GitHub calls are made and no repositories are created.',
      appId: null, installationId: null, privateKeyConfigured: false, targetOrg: this.env.GITHUB_TARGET_ORG };
  }
  async listReleases(org: string, repo: string): Promise<ReleaseInfo[]> {
    return ['v1.0.0', 'v1.1.0', 'v1.2.0'].map((tag, i) => ({ tag, name: `${repo} ${tag}`, commitSha: fakeSha(`${org}/${repo}@${tag}`), publishedAt: new Date(Date.now() - (3 - i) * 86400_000 * 20).toISOString() }));
  }
  async listOrgRepos(): Promise<OrgRepo[]> { return []; } // sandbox never contacts GitHub
  async resolveRef(org: string, repo: string, refType: 'tag' | 'commit', ref: string) { return refType === 'commit' ? ref : fakeSha(`${org}/${repo}@${ref}`); }
  async createRepository(i: RepoInput) { await this.delay(); return { url: `https://github.com/${this.env.GITHUB_TARGET_ORG}/${i.repoName}`, fullName: `${this.env.GITHUB_TARGET_ORG}/${i.repoName}` }; }
  async pushTemplate(i: RepoInput) {
    await this.delay();
    // Deterministic failure for demonstrating retry: names starting with "fail" break on the first attempt only.
    if (i.projectName.toLowerCase().startsWith('fail') && i.attempt === 1) throw new ProvisionError('SANDBOX_SIMULATED_FAILURE', 'The code host did not accept the request (simulated outage). You can retry safely.');
  }
  async applyConfiguration() { await this.delay(); }
}

/** Live provisioner: GitHub App authentication + pinned-commit copy via git. Requires real credentials and `git` on PATH. */
export class GithubProvisioner implements Provisioner {
  mode = 'live' as const;
  private cache: { token: string; exp: number } | null = null;
  constructor(private env: Env, private creds: () => { appId?: string; installationId?: string; privateKey?: string }, private fetchImpl: typeof fetch = fetch) {}

  invalidateToken() { this.cache = null; }
  private withTimeout(signal?: AbortSignal, ms = 30_000): AbortSignal {
    const timeout = AbortSignal.timeout(ms);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
  }
  private appJwt() {
    const { appId, privateKey } = this.creds();
    if (!appId || !privateKey) throw new ProvisionError('GITHUB_NOT_CONFIGURED', 'GitHub integration is not configured.');
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const iat = Math.floor(Date.now() / 1000) - 30;
    const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iat, exp: iat + 480, iss: appId })}`;
    const sig = createSign('RSA-SHA256').update(unsigned).sign(privateKey.replace(/\\n/g, '\n')).toString('base64url');
    return `${unsigned}.${sig}`;
  }
  private async token(signal?: AbortSignal): Promise<string> {
    if (this.cache && this.cache.exp > Date.now() + 60_000) return this.cache.token;
    const { installationId } = this.creds();
    if (!installationId) throw new ProvisionError('GITHUB_NOT_CONFIGURED', 'GitHub integration is not configured.');
    const res = await this.fetchImpl(`https://api.github.com/app/installations/${encodeURIComponent(installationId)}/access_tokens`, { method: 'POST', headers: this.headers(this.appJwt()), signal: this.withTimeout(signal) });
    if (!res.ok) throw new ProvisionError('GITHUB_AUTH_FAILED', 'Could not authenticate with GitHub.');
    const j = (await res.json()) as { token: string; expires_at: string };
    this.cache = { token: j.token, exp: new Date(j.expires_at).getTime() };
    return j.token;
  }
  private headers(bearer: string) { return { Authorization: `Bearer ${bearer}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'solucien-platform' }; }
  private async api(path: string, init: RequestInit = {}, signal?: AbortSignal) {
    const res = await this.fetchImpl(`https://api.github.com${path}`, { ...init, signal: this.withTimeout(signal), headers: { ...this.headers(await this.token(signal)), ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
    return res;
  }
  async health(): Promise<GithubConnection> {
    const { appId, installationId, privateKey } = this.creds();
    const base = { mode: 'live' as const, checkedAt: new Date().toISOString(), appId: appId ?? null, installationId: installationId ?? null, privateKeyConfigured: !!privateKey, targetOrg: this.env.GITHUB_TARGET_ORG };
    try {
      const res = await this.api(`/orgs/${encodeURIComponent(this.env.GITHUB_TARGET_ORG)}`);
      const remaining = res.headers.get('x-ratelimit-remaining');
      return { ...base, healthy: res.ok, message: res.ok ? 'Connected to GitHub.' : `GitHub responded ${res.status} for the target organisation.`, rateLimitRemaining: remaining !== null && remaining !== '' ? Number(remaining) : null };
    } catch (e) { return { ...base, healthy: false, message: e instanceof ProvisionError ? e.message : 'Could not reach GitHub.' }; }
  }
  async listOrgRepos(org: string): Promise<OrgRepo[]> {
    const out: OrgRepo[] = [];
    for (let page = 1; page <= 5; page++) { // up to 500 repositories
      const res = await this.api(`/orgs/${encodeURIComponent(org)}/repos?per_page=100&type=all&sort=updated&page=${page}`);
      if (!res.ok) throw new ProvisionError('GITHUB_REQUEST_FAILED', `Could not list repositories for ${org} (${res.status}). Check the GitHub App is installed on the organisation.`);
      const rows = (await res.json()) as Array<{ name: string; description: string | null; private: boolean; archived: boolean; is_template?: boolean; language: string | null; html_url: string; default_branch: string }>;
      out.push(...rows.map((r) => ({ name: r.name, description: r.description ?? '', private: r.private, archived: r.archived, isTemplate: !!r.is_template, language: r.language, url: r.html_url, defaultBranch: r.default_branch })));
      if (rows.length < 100) break;
    }
    return out;
  }
  async listReleases(org: string, repo: string): Promise<ReleaseInfo[]> {
    const res = await this.api(`/repos/${org}/${repo}/tags?per_page=30`);
    if (!res.ok) throw new ProvisionError('GITHUB_REQUEST_FAILED', `Could not list tags (${res.status}).`);
    return ((await res.json()) as Array<{ name: string; commit: { sha: string } }>).map((t) => ({ tag: t.name, name: t.name, commitSha: t.commit.sha, publishedAt: null }));
  }
  async resolveRef(org: string, repo: string, refType: 'tag' | 'commit', ref: string) {
    const o = encodeURIComponent(org); const rp = encodeURIComponent(repo);
    if (refType === 'commit') {
      const r = await this.api(`/repos/${o}/${rp}/commits/${encodeURIComponent(ref)}`);
      if (!r.ok) throw new ProvisionError('REF_NOT_FOUND', 'That commit was not found in the source repository.');
      return ((await r.json()) as { sha: string }).sha;
    }
    const encodedRef = ref.split('/').map(encodeURIComponent).join('/');
    const r = await this.api(`/repos/${o}/${rp}/git/ref/tags/${encodedRef}`);
    if (!r.ok) throw new ProvisionError('REF_NOT_FOUND', 'That tag was not found in the source repository.');
    let obj = ((await r.json()) as { object: { type: string; sha: string } }).object;
    for (let depth = 0; obj.type === 'tag' && depth < 10; depth++) {
      const t = await this.api(`/repos/${o}/${rp}/git/tags/${encodeURIComponent(obj.sha)}`);
      if (!t.ok) throw new ProvisionError('REF_NOT_FOUND', 'Could not resolve the annotated tag in the source repository.');
      obj = ((await t.json()) as { object: { type: string; sha: string } }).object;
    }
    if (obj.type === 'tag') throw new ProvisionError('REF_NOT_FOUND', 'Tag nesting exceeded maximum depth.');
    return obj.sha;
  }
  async createRepository(i: RepoInput, signal?: AbortSignal) {
    const org = encodeURIComponent(this.env.GITHUB_TARGET_ORG);
    const repo = encodeURIComponent(i.repoName);
    const existing = await this.api(`/repos/${org}/${repo}`, {}, signal);
    if (existing.ok) {
      const j = (await existing.json()) as { html_url: string; full_name: string; description: string | null };
      if (!j.description?.includes(i.projectId)) throw new ProvisionError('REPO_NAME_TAKEN', 'A repository with that name already exists and was not created by this project.');
      return { url: j.html_url, fullName: j.full_name };
    }
    if (existing.status !== 404) throw new ProvisionError('REPO_CHECK_FAILED', `Could not verify repository availability (${existing.status}).`);
    const res = await this.api(`/orgs/${org}/repos`, { method: 'POST', body: JSON.stringify({ name: i.repoName, private: true, description: `Solucien project ${i.projectId} — ${i.templateName} ${i.version}`, auto_init: false }) }, signal);
    if (!res.ok) throw new ProvisionError('REPO_CREATE_FAILED', `GitHub refused to create the repository (${res.status}).`);
    const j = (await res.json()) as { html_url: string; full_name: string };
    return { url: j.html_url, fullName: j.full_name };
  }
  async pushTemplate(i: RepoInput, signal?: AbortSignal) {
    const org = this.env.GITHUB_TARGET_ORG;
    const head = await this.api(`/repos/${encodeURIComponent(org)}/${encodeURIComponent(i.repoName)}/commits?per_page=1`, {}, signal);
    if (head.ok) return; // already populated by a previous attempt: do not push twice
    if (head.status !== 409) throw new ProvisionError('REPO_CHECK_FAILED', `Could not inspect the target repository (${head.status}).`);
    const token = await this.token(signal);
    const authHeader = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`;
    const dir = await mkdtemp(join(tmpdir(), 'solucien-'));
    // Pass credentials via GIT_CONFIG_* env vars only on network operations so the token never appears in argv.
    const git = (args: string[], withAuth = false) => run('git', args, {
      cwd: dir,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        ...(withAuth ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraheader', GIT_CONFIG_VALUE_0: authHeader } : {}),
      },
      timeout: 120_000,
      signal,
    });
    try {
      await git(['init', '-q', '-b', 'main']);
      await git(['fetch', '--depth', '1', `https://github.com/${encodeURIComponent(i.org)}/${encodeURIComponent(i.repo)}.git`, i.commitSha], true);
      await git(['checkout', '-q', '--detach', 'FETCH_HEAD']);
      await rm(join(dir, '.git'), { recursive: true, force: true });
      await git(['init', '-q', '-b', 'main']);
      await git(['add', '-A']);
      await git(['-c', 'user.name=Solucien Provisioner', '-c', 'user.email=provisioner@solucien.invalid', 'commit', '-q', '-m', `Initial commit from ${i.templateName} ${i.version}`]);
      await git(['push', '-q', `https://github.com/${encodeURIComponent(org)}/${encodeURIComponent(i.repoName)}.git`, 'main'], true);
    } catch (e) {
      throw new ProvisionError('TEMPLATE_COPY_FAILED', 'Copying the template into the new repository failed.' + (e instanceof Error && (e.message.includes('timed out') || e.name === 'AbortError') ? ' (timeout)' : ''));
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
  async applyConfiguration(i: RepoInput, signal?: AbortSignal) {
    const org = encodeURIComponent(this.env.GITHUB_TARGET_ORG); const path = `/repos/${org}/${encodeURIComponent(i.repoName)}/contents/solucien.project.json`;
    const cur = await this.api(path, {}, signal);
    const body: Record<string, unknown> = { message: 'Apply project configuration', content: Buffer.from(projectManifest(i)).toString('base64'), committer: { name: 'Solucien Provisioner', email: 'provisioner@solucien.invalid' } };
    if (cur.ok) body.sha = ((await cur.json()) as { sha: string }).sha;
    else if (cur.status !== 404) throw new ProvisionError('CONFIG_APPLY_FAILED', `Could not check existing project configuration (${cur.status}).`);
    const res = await this.api(path, { method: 'PUT', body: JSON.stringify(body) }, signal);
    if (!res.ok) throw new ProvisionError('CONFIG_APPLY_FAILED', `Could not write the project configuration (${res.status}).`);
  }
}
