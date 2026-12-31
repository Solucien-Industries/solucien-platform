import { describe, it, expect } from 'vitest';
// @ts-expect-error plain ESM script without types
import { computeAffected, loadWorkspaces } from '../../scripts/affected.mjs';
import { fileURLToPath } from 'node:url';

const ws = loadWorkspaces(fileURLToPath(new URL('../..', import.meta.url)));

describe('dependency-aware change detection', () => {
  it('maps an app-only change to that app alone', () => {
    const r = computeAffected(['apps/web/src/pages/Billing.tsx'], ws);
    expect(r).toMatchObject({ web: true, admin: false, api: false, integration: false });
  });
  it('a shared UI package change triggers both front-ends but not the API', () => {
    const r = computeAffected(['packages/ui/src/components.tsx'], ws);
    expect(r).toMatchObject({ web: true, admin: true, api: false });
  });
  it('a core package change (permissions) cascades to API, admin, web and integration tests', () => {
    const r = computeAffected(['packages/permissions/src/index.ts'], ws);
    expect(r).toMatchObject({ web: true, admin: true, api: true, integration: true });
    expect(r.workspaces).toEqual(expect.arrayContaining(['@solucien/types', '@solucien/auth', '@solucien/api-client', '@solucien/api']));
  });
  it('database changes reach the API but not the front-ends', () => {
    expect(computeAffected(['packages/database/src/migrations.ts'], ws)).toMatchObject({ api: true, web: false, admin: false });
  });
  it('root tooling or lockfile changes affect everything', () => {
    for (const f of ['package-lock.json', 'tooling/tsconfig/base.json', '.github/workflows/ci.yml']) expect(computeAffected([f], ws)).toMatchObject({ all: true, api: true, web: true, admin: true });
  });
  it('documentation-only changes affect nothing', () => {
    expect(computeAffected(['docs/security.md', 'README.md'], ws)).toMatchObject({ api: false, web: false, admin: false, integration: false, workspaces: [] });
  });
  it('agent tooling files (BMad skills) never trigger builds', () => {
    expect(computeAffected(['.claude/skills/bmad-method/SKILL.md', 'skills-lock.json', '_bmad/config.yaml', 'CLAUDE.md'], ws)).toMatchObject({ api: false, web: false, admin: false, workspaces: [] });
  });
  it('test-only changes trigger integration tests', () => { expect(computeAffected(['tests/security/security.test.ts'], ws).integration).toBe(true); });
});
