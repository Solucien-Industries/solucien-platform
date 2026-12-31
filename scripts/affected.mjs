#!/usr/bin/env node
/**
 * Dependency-aware change detection.
 * A change to a shared package marks every workspace that depends on it (directly or transitively) as affected.
 * Usage: node scripts/affected.mjs [--base origin/main] [--github-output]
 */
import { readFileSync, readdirSync, existsSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Files that influence every workspace. */
export const GLOBAL_PATTERNS = [/^package(-lock)?\.json$/, /^turbo\.json$/, /^tooling\//, /^eslint\.config\.js$/, /^\.github\/workflows\//, /^scripts\/affected\.mjs$/, /^\.nvmrc$/];

export function loadWorkspaces(root) {
  const out = [];
  for (const group of ['apps', 'packages']) {
    const dir = join(root, group); if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      const pj = join(dir, name, 'package.json'); if (!existsSync(pj)) continue;
      const p = JSON.parse(readFileSync(pj, 'utf8'));
      out.push({ name: p.name, dir: `${group}/${name}`, deps: Object.keys({ ...p.dependencies, ...p.devDependencies }) });
    }
  }
  return out;
}

export function computeAffected(changedFiles, workspaces) {
  const direct = new Set(); let all = false;
  for (const f of changedFiles) {
    if (GLOBAL_PATTERNS.some((r) => r.test(f))) { all = true; continue; }
    const ws = workspaces.find((w) => f.startsWith(`${w.dir}/`)); if (ws) direct.add(ws.name);
  }
  const affected = new Set(all ? workspaces.map((w) => w.name) : direct);
  for (let grew = true; grew; ) { // transitive dependents
    grew = false;
    for (const w of workspaces) if (!affected.has(w.name) && w.deps.some((d) => affected.has(d))) { affected.add(w.name); grew = true; }
  }
  const has = (n) => affected.has(`@solucien/${n}`);
  const testsTouched = changedFiles.some((f) => /^tests\//.test(f));
  return { all, workspaces: [...affected].sort(), api: has('api'), admin: has('admin'), web: has('web'),
    integration: has('api') || testsTouched, packages: workspaces.filter((w) => w.dir.startsWith('packages/') && affected.has(w.name)).map((w) => w.name) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const baseArg = process.argv.indexOf('--base'); const base = baseArg > -1 ? process.argv[baseArg + 1] : 'origin/main';
  let files = [];
  try { files = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean); }
  catch { files = ['package.json']; console.warn('Could not diff against', base, '— treating everything as changed.'); }
  const result = computeAffected(files, loadWorkspaces(root));
  console.log(JSON.stringify(result, null, 2));
  if (process.argv.includes('--github-output') && process.env.GITHUB_OUTPUT)
    for (const k of ['api', 'admin', 'web', 'integration', 'all']) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${result[k]}\n`);
}
