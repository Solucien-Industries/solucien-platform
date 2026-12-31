import { describe, it, expect } from 'vitest';
import { planTransition, computeReadiness } from './lifecycle';

describe('template lifecycle', () => {
  it('follows draft → review → approved → published', () => {
    expect(planTransition('submit', 'draft', 'draft')).toEqual({ ok: true, plan: { template: 'in_review', version: 'in_review' } });
    expect(planTransition('approve', 'in_review', 'in_review')).toEqual({ ok: true, plan: { template: 'approved', version: 'approved' } });
    expect(planTransition('publish', 'approved', 'approved')).toEqual({ ok: true, plan: { template: 'published', version: 'published' } });
  });
  it('cannot publish without approval or skip review', () => {
    expect(planTransition('publish', 'draft', 'draft').ok).toBe(false);
    expect(planTransition('publish', 'in_review', 'in_review').ok).toBe(false);
    expect(planTransition('approve', 'draft', 'draft').ok).toBe(false);
  });
  it('a new version of a live template does not unpublish it', () => {
    expect(planTransition('submit', 'published', 'draft')).toEqual({ ok: true, plan: { version: 'in_review' } });
  });
  it('rejection returns work to draft', () => { expect(planTransition('reject', 'in_review', 'in_review')).toEqual({ ok: true, plan: { template: 'draft', version: 'draft' } }); });
  it('guards archive and restore', () => {
    expect(planTransition('archive', 'published', 'published').ok).toBe(false);
    expect(planTransition('archive', 'deprecated', 'deprecated').ok).toBe(true);
    expect(planTransition('restore', 'archived', null)).toEqual({ ok: true, plan: { template: 'draft' } });
    expect(planTransition('restore', 'archived', 'approved')).toEqual({ ok: true, plan: { template: 'approved' } });
  });
  it('prevents unpublishing or deprecating non-live versions', () => {
    expect(planTransition('unpublish', 'published', 'superseded').ok).toBe(false);
    expect(planTransition('deprecate', 'published', 'draft').ok).toBe(false);
  });
  it('requires a pinned version to submit', () => { expect(planTransition('submit', 'draft', null).ok).toBe(false); });
});

describe('publish readiness', () => {
  const t = { name: 'Starter', summary: 'A sufficiently long summary text.', description: 'd'.repeat(60), category: 'Websites', features: ['a'], platforms: ['Web'], technologies: ['React'], docsUrl: 'https://docs.example.com', access: 'free', priceCents: 0 };
  const v = { commitSha: 'a'.repeat(40), refType: 'tag', ref: 'v1.0.0', checks: { ci: 'passed', security: 'passed', dependencies: 'passed', docs: 'passed', license: 'passed' }, status: 'approved' };
  it('passes when everything is in place', () => { expect(computeReadiness({ template: t, version: v, sourceApproved: true }).every((c) => c.ok)).toBe(true); });
  it('flags each missing requirement', () => {
    const r = (o: any) => computeReadiness({ template: { ...t, ...o.t }, version: o.v === null ? null : { ...v, ...o.v }, sourceApproved: o.s ?? true });
    expect(r({ t: { docsUrl: null } }).find((c) => c.key === 'docs')!.ok).toBe(false);
    expect(r({ v: { commitSha: 'abc' } }).find((c) => c.key === 'pinned')!.ok).toBe(false);
    expect(r({ v: { checks: { ...v.checks, security: 'failed' } } }).find((c) => c.key === 'checks')!.ok).toBe(false);
    expect(r({ s: false }).find((c) => c.key === 'source')!.ok).toBe(false);
    expect(r({ t: { access: 'paid', priceCents: 0 } }).find((c) => c.key === 'pricing')!.ok).toBe(false);
    expect(r({ v: { status: 'in_review' } }).find((c) => c.key === 'approval')!.ok).toBe(false);
  });
});
