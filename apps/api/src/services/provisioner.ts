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
  githubUsername?: string | null;
}
export interface UpgradePrInput {
  projectId: string; repoFullName: string; projectName: string; templateName: string;
  fromVersion: string; toVersion: string; commitSha: string; releaseNotes: string; breakingChanges: string;
  sourceOrg: string; sourceRepo: string; config: Record<string, unknown>; branchName: string;
}
export interface OrgRepo { name: string; description: string; private: boolean; archived: boolean; isTemplate: boolean; language: string | null; url: string; defaultBranch: string }
export interface Provisioner {
  mode: 'sandbox' | 'live';
  listOrgRepos(org: string): Promise<OrgRepo[]>;
  health(): Promise<GithubConnection>;
  listReleases(org: string, repo: string): Promise<ReleaseInfo[]>;
  resolveRef(org: string, repo: string, refType: 'tag' | 'commit', ref: string): Promise<string>;
  invalidateToken?(): void;
  createRepository(i: RepoInput, signal?: AbortSignal): Promise<{ url: string; fullName: string }>;
  pushTemplate(i: RepoInput, signal?: AbortSignal): Promise<void>;
  applyConfiguration(i: RepoInput, signal?: AbortSignal): Promise<void>;
  addCollaborator?(repoFullName: string, githubUsername: string, signal?: AbortSignal): Promise<void>;
  openUpgradePullRequest?(i: UpgradePrInput, signal?: AbortSignal): Promise<{ prNumber: number; prUrl: string }>;
}

export const projectManifest = (i: Pick<RepoInput, 'projectId' | 'projectName' | 'templateName' | 'version' | 'org' | 'repo' | 'commitSha' | 'config'>) => JSON.stringify({
  projectId: i.projectId, name: i.projectName, template: { name: i.templateName, version: i.version, source: `${i.org}/${i.repo}`, commit: i.commitSha }, configuration: i.config,
}, null, 2) + '\n';

const fakeSha = (s: string) => createHash('sha1').update(s).digest('hex');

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
  async listOrgRepos(): Promise<OrgRepo[]> { return []; }
  async resolveRef(org: string, repo: string, refType: 'tag' | 'commit', ref: string) { return refType === 'commit' ? ref : fakeSha(`${org}/${repo}@${ref}`); }
  async createRepository(i: RepoInput) { await this.delay(); return { url: `https://github.com/${this.env.GITHUB_TARGET_ORG}/${i.repoName}`, fullName: `${this.env.GITHUB_TARGET_ORG}/${i.repoName}` }; }
  async pushTemplate(i: RepoInput) {
    await this.delay();
    if (i.projectName.toLowerCase().startsWith('fail') && i.attempt === 1) throw new ProvisionError('SANDBOX_SIMULATED_FAILURE', 'The code host did not accept the request (simulated outage). You can retry safely.');
  }
  async applyConfiguration() { await this.delay(); }
  async addCollaborator() { await this.delay(); }
  async openUpgradePullRequest(i: UpgradePrInput) {
    await this.delay();
    const prNumber = 1 + (parseInt(fakeSha(`${i.projectId}:${i.toVersion}`).slice(0, 4), 16) % 900);
    return { prNumber, prUrl: `https://github.com/${i.repoFullName}/pull/${prNumber}` };
  }
}

export interface GithubCreds { appId?: string; installationId?: string; sourceInstallationId?: string; privateKey?: string }

/** Live provisioner: GitHub App authentication (with optional split source/target installation IDs) + pinned-commit copy via git. */
export class GithubProvisioner implements Provisioner {
  mode = 'live' as const;
  private cache = new Map<string, { token: string; exp: number }>();
  constructor(private env: Env, private creds: () => GithubCreds, private fetchImpl: typeof fetch = fetch) {}

  invalidateToken() { this.cache.clear(); }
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
  private async token(scope: 'source' | 'target' = 'target', signal?: AbortSignal): Promise<string> {
    const c = this.creds();
    const instId = scope === 'source' ? (c.sourceInstallationId || c.installationId) : c.installationId;
    if (!instId) throw new ProvisionError('GITHUB_NOT_CONFIGURED', 'GitHub integration is not configured.');
    const cached = this.cache.get(instId);
    if (cached && cached.exp > Date.now() + 60_000) return cached.token;
    const res = await this.fetchImpl(`https://api.github.com/app/installations/${encodeURIComponent(instId)}/access_tokens`, { method: 'POST', headers: this.headers(this.appJwt()), signal: this.withTimeout(signal) });
    if (!res.ok) throw new ProvisionError('GITHUB_AUTH_FAILED', 'Could not authenticate with GitHub.');
    const j = (await res.json()) as { token: string; expires_at: string };
    this.cache.set(instId, { token: j.token, exp: new Date(j.expires_at).getTime() });
    return j.token;
  }
  private headers(bearer: string) { return { Authorization: `Bearer ${bearer}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'solucien-platform' }; }
  private async api(path: string, init: RequestInit = {}, signal?: AbortSignal, scope: 'source' | 'target' = 'target') {
    return this.fetchImpl(`https://api.github.com${path}`, { ...init, signal: this.withTimeout(signal), headers: { ...this.headers(await this.token(scope, signal)), ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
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
    for (let page = 1; page <= 5; page++) {
      const res = await this.api(`/orgs/${encodeURIComponent(org)}/repos?per_page=100&type=all&sort=updated&page=${page}`, {}, undefined, 'source');
      if (!res.ok) throw new ProvisionError('GITHUB_REQUEST_FAILED', `Could not list repositories for ${org} (${res.status}). Check the GitHub App is installed on the organisation.`);
      const rows = (await res.json()) as Array<{ name: string; description: string | null; private: boolean; archived: boolean; is_template?: boolean; language: string | null; html_url: string; default_branch: string }>;
      out.push(...rows.map((r) => ({ name: r.name, description: r.description ?? '', private: r.private, archived: r.archived, isTemplate: !!r.is_template, language: r.language, url: r.html_url, defaultBranch: r.default_branch })));
      if (rows.length < 100) break;
    }
    return out;
  }
  async listReleases(org: string, repo: string): Promise<ReleaseInfo[]> {
    const res = await this.api(`/repos/${encodeURIComponent(org)}/${encodeURIComponent(repo)}/tags?per_page=30`, {}, undefined, 'source');
    if (!res.ok) throw new ProvisionError('GITHUB_REQUEST_FAILED', `Could not list tags (${res.status}).`);
    return ((await res.json()) as Array<{ name: string; commit: { sha: string } }>).map((t) => ({ tag: t.name, name: t.name, commitSha: t.commit.sha, publishedAt: null }));
  }
  async resolveRef(org: string, repo: string, refType: 'tag' | 'commit', ref: string) {
    const o = encodeURIComponent(org); const rp = encodeURIComponent(repo);
    if (refType === 'commit') {
      const r = await this.api(`/repos/${o}/${rp}/commits/${encodeURIComponent(ref)}`, {}, undefined, 'source');
      if (!r.ok) throw new ProvisionError('REF_NOT_FOUND', 'That commit was not found in the source repository.');
      return ((await r.json()) as { sha: string }).sha;
    }
    const encodedRef = ref.split('/').map(encodeURIComponent).join('/');
    const r = await this.api(`/repos/${o}/${rp}/git/ref/tags/${encodedRef}`, {}, undefined, 'source');
    if (!r.ok) throw new ProvisionError('REF_NOT_FOUND', 'That tag was not found in the source repository.');
    let obj = ((await r.json()) as { object: { type: string; sha: string } }).object;
    for (let depth = 0; obj.type === 'tag' && depth < 10; depth++) {
      const t = await this.api(`/repos/${o}/${rp}/git/tags/${encodeURIComponent(obj.sha)}`, {}, undefined, 'source');
      if (!t.ok) throw new ProvisionError('REF_NOT_FOUND', 'Could not resolve the annotated tag in the source repository.');
      obj = ((await t.json()) as { object: { type: string; sha: string } }).object;
    }
    if (obj.type === 'tag') throw new ProvisionError('REF_NOT_FOUND', 'Tag nesting exceeded maximum depth.');
    return obj.sha;
  }
  async createRepository(i: RepoInput, signal?: AbortSignal) {
    const org = encodeURIComponent(this.env.GITHUB_TARGET_ORG); const repo = encodeURIComponent(i.repoName);
    const existing = await this.api(`/repos/${org}/${repo}`, {}, signal, 'target');
    if (existing.ok) {
      const j = (await existing.json()) as { html_url: string; full_name: string; description: string | null };
      if (!j.description?.includes(i.projectId)) throw new ProvisionError('REPO_NAME_TAKEN', 'A repository with that name already exists and was not created by this project.');
      return { url: j.html_url, fullName: j.full_name };
    }
    if (existing.status !== 404) throw new ProvisionError('REPO_CHECK_FAILED', `Could not verify repository availability (${existing.status}).`);
    const res = await this.api(`/orgs/${org}/repos`, { method: 'POST', body: JSON.stringify({ name: i.repoName, private: true, description: `Solucien project ${i.projectId} — ${i.templateName} ${i.version}`, auto_init: false }) }, signal, 'target');
    if (!res.ok) throw new ProvisionError('REPO_CREATE_FAILED', `GitHub refused to create the repository (${res.status}).`);
    const j = (await res.json()) as { html_url: string; full_name: string };
    return { url: j.html_url, fullName: j.full_name };
  }
  async pushTemplate(i: RepoInput, signal?: AbortSignal) {
    const org = this.env.GITHUB_TARGET_ORG;
    const head = await this.api(`/repos/${encodeURIComponent(org)}/${encodeURIComponent(i.repoName)}/commits?per_page=1`, {}, signal, 'target');
    if (head.ok) return;
    if (head.status !== 409) throw new ProvisionError('REPO_CHECK_FAILED', `Could not inspect the target repository (${head.status}).`);
    const srcToken = await this.token('source', signal);
    const dstToken = await this.token('target', signal);
    const dir = await mkdtemp(join(tmpdir(), 'solucien-'));
    const git = (args: string[], authToken?: string) => run('git', args, {
      cwd: dir,
      env: {
        ...process.env, GIT_TERMINAL_PROMPT: '0',
        ...(authToken ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraheader', GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${authToken}`).toString('base64')}` } : {}),
      },
      timeout: 120_000, signal,
    });
    try {
      await git(['init', '-q', '-b', 'main']);
      await git(['fetch', '--depth', '1', `https://github.com/${encodeURIComponent(i.org)}/${encodeURIComponent(i.repo)}.git`, i.commitSha], srcToken);
      await git(['checkout', '-q', '--detach', 'FETCH_HEAD']);
      await rm(join(dir, '.git'), { recursive: true, force: true });
      await git(['init', '-q', '-b', 'main']);
      await git(['add', '-A']);
      await git(['-c', 'user.name=Solucien Provisioner', '-c', 'user.email=provisioner@solucien.invalid', 'commit', '-q', '-m', `Initial commit from ${i.templateName} ${i.version}`]);
      await git(['push', '-q', `https://github.com/${encodeURIComponent(org)}/${encodeURIComponent(i.repoName)}.git`, 'main'], dstToken);
    } catch (e) {
      throw new ProvisionError('TEMPLATE_COPY_FAILED', 'Copying the template into the new repository failed.' + (e instanceof Error && (e.message.includes('timed out') || e.name === 'AbortError') ? ' (timeout)' : ''));
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
  async applyConfiguration(i: RepoInput, signal?: AbortSignal) {
    const org = encodeURIComponent(this.env.GITHUB_TARGET_ORG); const path = `/repos/${org}/${encodeURIComponent(i.repoName)}/contents/solucien.project.json`;
    const cur = await this.api(path, {}, signal, 'target');
    const body: Record<string, unknown> = { message: 'Apply project configuration', content: Buffer.from(projectManifest(i)).toString('base64'), committer: { name: 'Solucien Provisioner', email: 'provisioner@solucien.invalid' } };
    if (cur.ok) body.sha = ((await cur.json()) as { sha: string }).sha;
    else if (cur.status !== 404) throw new ProvisionError('CONFIG_APPLY_FAILED', `Could not check existing project configuration (${cur.status}).`);
    const res = await this.api(path, { method: 'PUT', body: JSON.stringify(body) }, signal, 'target');
    if (!res.ok) throw new ProvisionError('CONFIG_APPLY_FAILED', `Could not write the project configuration (${res.status}).`);
  }
  /** Idempotently invites the customer's GitHub username as a collaborator with write access. */
  async addCollaborator(repoFullName: string, githubUsername: string, signal?: AbortSignal) {
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(githubUsername)) {
      throw new ProvisionError('INVALID_GITHUB_USERNAME', 'GitHub username is not valid.');
    }
    const [o, rp] = repoFullName.split('/');
    if (!o || !rp) throw new ProvisionError('INVALID_REPO', 'Invalid repository name.');
    const res = await this.api(`/repos/${encodeURIComponent(o)}/${encodeURIComponent(rp)}/collaborators/${encodeURIComponent(githubUsername)}`, { method: 'PUT', body: JSON.stringify({ permission: 'push' }) }, signal, 'target');
    if (!res.ok && res.status !== 204 && res.status !== 201) {
      throw new ProvisionError('COLLABORATOR_INVITE_FAILED', `Could not invite ${githubUsername} to the repository (${res.status}).`);
    }
  }
  /** Opens an idempotent upgrade pull request bumping solucien.project.json to the new template version. */
  async openUpgradePullRequest(i: UpgradePrInput, signal?: AbortSignal): Promise<{ prNumber: number; prUrl: string }> {
    const [o, rp] = i.repoFullName.split('/');
    if (!o || !rp) throw new ProvisionError('INVALID_REPO', 'Invalid repository name.');
    const repoPath = `/repos/${encodeURIComponent(o)}/${encodeURIComponent(rp)}`;
    const existing = await this.api(`${repoPath}/pulls?head=${encodeURIComponent(`${o}:${i.branchName}`)}&state=all`, {}, signal, 'target');
    if (existing.ok) {
      const prs = (await existing.json()) as Array<{ number: number; html_url: string }>;
      if (prs[0]) return { prNumber: prs[0].number, prUrl: prs[0].html_url };
    }
    const baseRef = await this.api(`${repoPath}/git/ref/heads/main`, {}, signal, 'target');
    if (!baseRef.ok) throw new ProvisionError('UPGRADE_FAILED', `Could not read main branch (${baseRef.status}).`);
    const baseSha = ((await baseRef.json()) as { object: { sha: string } }).object.sha;
    const createBranch = await this.api(`${repoPath}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${i.branchName}`, sha: baseSha }) }, signal, 'target');
    if (!createBranch.ok && createBranch.status !== 422) throw new ProvisionError('UPGRADE_FAILED', `Could not create upgrade branch (${createBranch.status}).`);
    const curManifest = await this.api(`${repoPath}/contents/solucien.project.json?ref=${encodeURIComponent(i.branchName)}`, {}, signal, 'target');
    const manifestBody: Record<string, unknown> = {
      message: `Upgrade ${i.templateName} to v${i.toVersion}`,
      branch: i.branchName,
      content: Buffer.from(projectManifest({ projectId: i.projectId, projectName: i.projectName, templateName: i.templateName, version: i.toVersion, org: i.sourceOrg, repo: i.sourceRepo, commitSha: i.commitSha, config: i.config })).toString('base64'),
    };
    if (curManifest.ok) manifestBody.sha = ((await curManifest.json()) as { sha: string }).sha;
    const put = await this.api(`${repoPath}/contents/solucien.project.json`, { method: 'PUT', body: JSON.stringify(manifestBody) }, signal, 'target');
    if (!put.ok) throw new ProvisionError('UPGRADE_FAILED', `Could not update project manifest (${put.status}).`);
    const body = [`Upgrades **${i.templateName}** from \`v${i.fromVersion}\` to \`v${i.toVersion}\` (\`${i.commitSha.slice(0, 10)}\`).`, '', i.releaseNotes ? `### Release notes\n${i.releaseNotes}` : '', i.breakingChanges ? `### Breaking changes\n${i.breakingChanges}` : ''].filter(Boolean).join('\n');
    const pr = await this.api(`${repoPath}/pulls`, { method: 'POST', body: JSON.stringify({ title: `Upgrade ${i.templateName} to v${i.toVersion}`, head: i.branchName, base: 'main', body }) }, signal, 'target');
    if (!pr.ok) throw new ProvisionError('UPGRADE_FAILED', `Could not open pull request (${pr.status}).`);
    const createdPr = (await pr.json()) as { number: number; html_url: string };
    return { prNumber: createdPr.number, prUrl: createdPr.html_url };
  }
}
