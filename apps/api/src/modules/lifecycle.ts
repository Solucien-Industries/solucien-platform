import type { Permission } from '@solucien/permissions';
import type { ReadinessCheck, TemplateAction, TemplateStatus, VersionStatus } from '@solucien/types';

export const ACTION_PERMISSION: Record<TemplateAction, Permission> = {
  submit: 'template.submit_review', approve: 'template.approve', reject: 'template.approve', publish: 'template.publish',
  unpublish: 'template.publish', deprecate: 'template.deprecate', archive: 'template.archive', restore: 'template.archive',
};

export interface Plan { template?: TemplateStatus; version?: VersionStatus }
export type PlanResult = { ok: true; plan: Plan } | { ok: false; error: string };

/** Pure state machine: which statuses an action produces, or why it is not allowed. */
export function planTransition(action: TemplateAction, t: TemplateStatus, v: VersionStatus | null): PlanResult {
  const no = (error: string): PlanResult => ({ ok: false, error });
  switch (action) {
    case 'submit':
      if (!v) return no('Register a pinned version before submitting for review.');
      if (v !== 'draft') return no('Only a draft version can be submitted.');
      if (t === 'draft') return { ok: true, plan: { template: 'in_review', version: 'in_review' } };
      if (t === 'published') return { ok: true, plan: { version: 'in_review' } };
      return no(`A ${t.replace('_', ' ')} template cannot be submitted.`);
    case 'approve':
      if (v !== 'in_review') return no('There is no version awaiting review.');
      if (t === 'in_review') return { ok: true, plan: { template: 'approved', version: 'approved' } };
      if (t === 'published') return { ok: true, plan: { version: 'approved' } };
      return no('This template is not in review.');
    case 'reject':
      if (v !== 'in_review') return no('There is no version awaiting review.');
      if (t === 'in_review') return { ok: true, plan: { template: 'draft', version: 'draft' } };
      if (t === 'published') return { ok: true, plan: { version: 'draft' } };
      return no('This template is not in review.');
    case 'publish':
      if (v !== 'approved') return no('Only an approved version can be published.');
      if (t === 'approved' || t === 'published') return { ok: true, plan: { template: 'published', version: 'published' } };
      return no(`A ${t.replace('_', ' ')} template cannot be published.`);
    case 'unpublish':
      if (t !== 'published') return no('Only a published template can be unpublished.');
      if (v && v !== 'published') return no('Only the published version can be unpublished.');
      return { ok: true, plan: { template: 'approved', version: 'approved' } };
    case 'deprecate':
      if (t !== 'published' && t !== 'approved') return no('Only published or approved templates can be deprecated.');
      if (v && !['published', 'approved'].includes(v)) return no('Only a published or approved version can be deprecated.');
      return { ok: true, plan: { template: 'deprecated', version: 'deprecated' } };
    case 'archive':
      return ['draft', 'approved', 'deprecated'].includes(t) ? { ok: true, plan: { template: 'archived' } } : no('Unpublish or deprecate a live template before archiving it.');
    case 'restore':
      if (t !== 'archived') return no('Only archived templates can be restored.');
      return { ok: true, plan: { template: v === 'approved' ? 'approved' : 'draft' } };
  }
}

/** Which version an action targets when the caller does not name one. */
export function defaultTargetStatus(action: TemplateAction): VersionStatus[] {
  switch (action) {
    case 'submit': return ['draft'];
    case 'approve': case 'reject': return ['in_review'];
    case 'publish': return ['approved'];
    default: return ['published', 'approved', 'deprecated', 'draft', 'in_review'];
  }
}

export interface ReadinessInput {
  template: { name: string; summary: string; description: string; category: string; features: string[]; platforms: string[]; technologies: string[]; docsUrl: string | null; access: string; priceCents: number };
  version: { commitSha: string; refType: string; ref: string; checks: Record<string, string>; status: string } | null;
  sourceApproved: boolean;
}

/** Everything that must be true before a template version may become customer-visible. */
export function computeReadiness({ template: t, version: v, sourceApproved }: ReadinessInput): ReadinessCheck[] {
  const missing: string[] = [];
  if (t.name.trim().length < 2) missing.push('name');
  if (t.summary.trim().length < 20) missing.push('summary (20+ characters)');
  if (t.description.trim().length < 50) missing.push('description (50+ characters)');
  if (!t.category) missing.push('category');
  if (!t.features.length) missing.push('at least one feature');
  if (!t.platforms.length) missing.push('platform');
  if (!t.technologies.length) missing.push('technology');
  const checks = v?.checks ?? {};
  const failing = ['ci', 'security', 'dependencies', 'docs', 'license'].filter((k) => checks[k] !== 'passed');
  return [
    { key: 'metadata', label: 'Required catalogue metadata is complete', ok: missing.length === 0, detail: missing.length ? `Missing: ${missing.join(', ')}` : undefined },
    { key: 'source', label: 'Source repository is on the approved list', ok: !!v && sourceApproved, detail: !v ? 'No version registered' : sourceApproved ? undefined : 'Add the repository under Sources' },
    { key: 'pinned', label: 'Version is pinned to an immutable commit', ok: !!v && /^[0-9a-f]{40}$/.test(v.commitSha) && !!v.ref },
    { key: 'docs', label: 'Documentation link provided', ok: !!t.docsUrl },
    { key: 'checks', label: 'Automated checks passed (CI, security, dependencies, docs, licence)', ok: !!v && failing.length === 0, detail: v && failing.length ? `Not passed: ${failing.join(', ')}` : undefined },
    { key: 'pricing', label: 'Access and pricing are consistent', ok: t.access !== 'paid' || t.priceCents > 0, detail: t.access === 'paid' && t.priceCents <= 0 ? 'Paid templates need a price' : undefined },
    { key: 'approval', label: 'Version approved by an authorised reviewer', ok: !!v && ['approved', 'published'].includes(v.status) },
  ];
}
