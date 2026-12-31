import { now } from '@solucien/database';
import type { JobStage } from '@solucien/types';
import type { AppContext } from '../context';
import { ProvisionError, type RepoInput } from './provisioner';
import { dispatchUserWebhook } from './webhooks';

export const STAGES: Array<{ key: string; label: string }> = [
  { key: 'validate', label: 'Validating request' },
  { key: 'repository', label: 'Creating repository' },
  { key: 'template', label: 'Copying pinned template' },
  { key: 'configuration', label: 'Applying configuration' },
  { key: 'finalize', label: 'Finalising project' },
];
export const initialStages = (): JobStage[] => STAGES.map((s) => ({ ...s, status: 'pending' }));

/**
 * Durable, DB-backed provisioning queue. State survives restarts, stages are checkpointed so a retry resumes
 * where it stopped, and every external step is idempotent so retries never create duplicates.
 */
export class JobRunner {
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private activeJobId: string | null = null;
  private activeAbort: AbortController | null = null;
  private lastPruneAt = 0;
  constructor(private ctx: () => AppContext) {}

  /** Remove expired transient records while preserving all financial and audit records. */
  pruneExpiredData(nowMs = Date.now()): { sessions: number; authTokens: number; webhookEvents: number } {
    const { db } = this.ctx();
    const sessionsCutoff = new Date(nowMs - 30 * 86400_000).toISOString();
    const tokensCutoff = new Date(nowMs - 7 * 86400_000).toISOString();
    const webhooksCutoff = new Date(nowMs - 90 * 86400_000).toISOString();
    const sessions = db.prepare('DELETE FROM sessions WHERE (revoked_at IS NOT NULL AND revoked_at < ?) OR expires_at < ?').run(sessionsCutoff, sessionsCutoff).changes;
    const authTokens = db.prepare('DELETE FROM auth_tokens WHERE (used_at IS NOT NULL AND used_at < ?) OR expires_at < ?').run(tokensCutoff, tokensCutoff).changes;
    const webhookEvents = db.prepare('DELETE FROM webhook_events WHERE received_at < ?').run(webhooksCutoff).changes;
    this.lastPruneAt = nowMs;
    return { sessions, authTokens, webhookEvents };
  }

  start(intervalMs = 1000) {
    const { db } = this.ctx();
    // Jobs interrupted by a crash/redeploy go back to the queue; their completed stages are kept.
    db.prepare("UPDATE provisioning_jobs SET status = 'queued', updated_at = ? WHERE status = 'running'").run(now());
    this.pruneExpiredData();
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.activeAbort?.abort();
  }

  private sweepTimeouts() {
    const c = this.ctx();
    const cutoff = new Date(Date.now() - c.env.JOB_TIMEOUT_MS).toISOString();
    const stale = c.db.prepare("SELECT id FROM provisioning_jobs WHERE status = 'running' AND started_at < ?").all(cutoff) as Array<{ id: string }>;
    for (const { id } of stale) {
      if (this.activeJobId === id) this.activeAbort?.abort();
      void this.fail(id, new ProvisionError('TIMEOUT', 'Provisioning took too long and was stopped. You can retry safely.'));
    }
  }

  /** Process everything currently queued. Safe to call repeatedly; used by the interval and by tests. */
  async tick(): Promise<number> {
    const c = this.ctx();
    this.sweepTimeouts();
    if (Date.now() - this.lastPruneAt > 3600_000) this.pruneExpiredData();
    if (this.busy) return 0;
    if (!c.settings.moduleEnabled('marketplace')) return 0;
    this.busy = true; let n = 0;
    try {
      for (;;) {
        const row = c.db.prepare("SELECT id FROM provisioning_jobs WHERE status = 'queued' ORDER BY created_at, rowid LIMIT 1").get() as { id: string } | undefined;
        if (!row) break;
        const claimed = c.db.prepare("UPDATE provisioning_jobs SET status = 'running', attempts = attempts + 1, started_at = ?, updated_at = ?, error_code = NULL, error_message = NULL WHERE id = ? AND status = 'queued'").run(now(), now(), row.id);
        if (claimed.changes !== 1) continue;
        n++; await this.execute(row.id);
      }
    } finally { this.busy = false; this.activeJobId = null; this.activeAbort = null; }
    return n;
  }
  kick() { setImmediate(() => void this.tick()); }

  private save(id: string, stages: JobStage[], stage: string) { this.ctx().t.jobs.update(id, { stages, stage, updatedAt: now() }); }

  private async execute(jobId: string) {
    const c = this.ctx();
    const job = c.t.jobs.get(jobId)!;
    const project = c.t.projects.get(job.projectId)!;
    const version = c.t.versions.get(project.templateVersionId)!;
    const template = c.t.templates.get(project.templateId)!;
    const stages: JobStage[] = job.stages;
    const abort = new AbortController();
    this.activeJobId = jobId;
    this.activeAbort = abort;
    const input: RepoInput = {
      projectId: project.id, repoName: project.repoName, projectName: project.name, templateName: template.name, version: version.version,
      org: version.sourceOrg, repo: version.sourceRepo, commitSha: version.commitSha, attempt: job.attempts, config: project.config ?? {},
      githubUsername: project.githubUsername ?? null,
    };
    try {
      for (const s of stages) {
        if (c.t.jobs.get(jobId)!.cancelRequested) return this.finishCancelled(jobId, project.id);
        if (abort.signal.aborted) throw new ProvisionError('TIMEOUT', 'Provisioning took too long and was stopped. You can retry safely.');
        if (s.status === 'done') continue;
        s.status = 'running'; s.startedAt = now(); this.save(jobId, stages, s.key);
        try {
          switch (s.key) {
            case 'validate': {
              const src = c.t.sources.find({ org: version.sourceOrg, repo: version.sourceRepo });
              if (!src || !src.active) throw new ProvisionError('SOURCE_NOT_APPROVED', 'The template source is not on the approved list.');
              if (!/^[0-9a-f]{40}$/.test(version.commitSha)) throw new ProvisionError('VERSION_NOT_PINNED', 'The template version is not pinned to a commit.');
              break;
            }
            case 'repository': { const r = await c.provisioner.createRepository(input, abort.signal); c.t.projects.update(project.id, { repoUrl: r.url, repoFullName: r.fullName, mode: c.provisioner.mode, updatedAt: now() }); break; }
            case 'template': await c.provisioner.pushTemplate(input, abort.signal); break;
            case 'configuration': await c.provisioner.applyConfiguration(input, abort.signal); break;
            case 'finalize': {
              if (project.githubUsername && project.repoFullName && c.provisioner.addCollaborator) {
                await c.provisioner.addCollaborator(project.repoFullName, project.githubUsername, abort.signal);
              }
              break;
            }
          }
        } catch (e) { s.status = 'failed'; s.finishedAt = now(); this.save(jobId, stages, s.key); throw e; }
        s.status = 'done'; s.finishedAt = now(); this.save(jobId, stages, s.key);
      }
    } catch (e) {
      if (c.t.jobs.get(jobId)?.status === 'failed') return; // already timed out by sweeper
      return this.fail(jobId, e);
    }
    const latestJob = c.t.jobs.get(jobId)!;
    if (latestJob.cancelRequested) return this.finishCancelled(jobId, project.id);
    if (latestJob.status === 'failed') return; // timed out while finishing
    c.t.jobs.update(jobId, { status: 'succeeded', finishedAt: now(), updatedAt: now() });
    c.db.prepare("UPDATE projects SET status = 'ready', updated_at = ?, last_activity_at = ? WHERE id = ? AND status != 'archived'").run(now(), now(), project.id);
    const freshProject = c.t.projects.get(project.id)!;
    try { c.db.prepare('INSERT INTO analytics_events (id, event_type, template_id, project_id, user_id, created_at) VALUES (?,?,?,?,?,?)').run(`evt_${project.id}_ready`, 'project.ready', project.templateId, project.id, freshProject.ownerId, now()); } catch { /* ignore */ }
    c.audit.record(null, null, { action: 'project.provisioned', entityType: 'project', entityId: project.id, meta: { jobId, attempts: job.attempts } });
    await c.notify.notify(freshProject.ownerId, { type: 'project_ready', title: `“${freshProject.name}” is ready`, body: `Your ${template.name} project finished provisioning.`, link: `/projects/${project.id}` },
      { template: 'project_ready', vars: { project: freshProject.name, template: template.name, link: `${c.env.WEB_URL}/projects/${project.id}` } });
    void dispatchUserWebhook(c, freshProject.ownerId, 'project.ready', { projectId: project.id, name: freshProject.name, repoUrl: freshProject.repoUrl, template: template.slug });
  }

  private async fail(jobId: string, e: unknown) {
    const c = this.ctx();
    const job = c.t.jobs.get(jobId); if (!job || job.status === 'failed') return;
    const known = e instanceof ProvisionError;
    if (!known) c.log.error({ err: e, jobId }, 'provisioning job crashed');
    const code = known ? e.code : 'INTERNAL';
    const message = known ? e.message : 'An unexpected error interrupted provisioning. You can retry safely.';
    c.t.jobs.update(jobId, { status: 'failed', errorCode: code, errorMessage: message, finishedAt: now(), updatedAt: now() });
    const project = c.t.projects.get(job.projectId)!;
    c.db.prepare("UPDATE projects SET status = 'failed', updated_at = ? WHERE id = ? AND status != 'archived'").run(now(), project.id);
    try { c.db.prepare('INSERT INTO analytics_events (id, event_type, template_id, project_id, user_id, created_at) VALUES (?,?,?,?,?,?)').run(`evt_${project.id}_${Date.now()}_fail`, 'project.failed', project.templateId, project.id, project.ownerId, now()); } catch { /* ignore */ }
    c.audit.record(null, null, { action: 'project.provisioning_failed', entityType: 'project', entityId: project.id, meta: { jobId, code, attempts: job.attempts } });
    await c.notify.notify(project.ownerId, { type: 'provisioning_failed', title: `Provisioning failed for “${project.name}”`, body: message, link: `/projects/${project.id}` },
      { template: 'provisioning_failed', vars: { project: project.name, link: `${c.env.WEB_URL}/projects/${project.id}` } });
    void dispatchUserWebhook(c, project.ownerId, 'project.failed', { projectId: project.id, name: project.name, errorCode: code, errorMessage: message });
  }

  private finishCancelled(jobId: string, projectId: string) {
    const c = this.ctx();
    c.t.jobs.update(jobId, { status: 'cancelled', finishedAt: now(), updatedAt: now() });
    c.db.prepare("UPDATE projects SET status = 'cancelled', updated_at = ? WHERE id = ? AND status != 'archived'").run(now(), projectId);
  }

  // ----- commands -----
  enqueue(projectId: string, initiatedBy: string | null) {
    const c = this.ctx(); const id = `job_${projectId.slice(4)}`;
    c.t.jobs.insert({ id, projectId, status: 'queued', stage: 'validate', stages: initialStages(), attempts: 0, initiatedBy, cancelRequested: false, createdAt: now(), updatedAt: now() });
    return id;
  }
  /** Re-queue a failed/cancelled job. Completed stages are preserved so work resumes, never repeats. */
  retry(jobId: string): boolean {
    const c = this.ctx(); const job = c.t.jobs.get(jobId);
    if (!job || !['failed', 'cancelled'].includes(job.status)) return false;
    const project = c.t.projects.get(job.projectId);
    if (!project || project.status === 'archived') return false;
    const stages: JobStage[] = job.stages.map((s: JobStage) => (s.status === 'done' ? s : { key: s.key, label: s.label, status: 'pending' }));
    c.t.jobs.update(jobId, { status: 'queued', stages, cancelRequested: false, errorCode: null, errorMessage: null, finishedAt: null, updatedAt: now() });
    c.t.projects.update(job.projectId, { status: 'provisioning', updatedAt: now() });
    this.kick();
    return true;
  }
  cancel(jobId: string): boolean {
    const c = this.ctx(); const job = c.t.jobs.get(jobId);
    if (!job) return false;
    if (job.status === 'queued') { this.finishCancelled(jobId, job.projectId); return true; }
    if (job.status === 'running') { c.t.jobs.update(jobId, { cancelRequested: true, updatedAt: now() }); return true; }
    return false;
  }
}
