#!/usr/bin/env node
/**
 * Safely inspect or purge fictional `demo-templates` records while keeping real
 * `Solucien-Industries` repositories intact.
 *
 * Usage:
 *   node scripts/purge-demo.mjs                 # dry-run (default)
 *   node scripts/purge-demo.mjs --confirm       # apply changes (backs up DB first)
 *   node scripts/purge-demo.mjs --db path/to/db --confirm
 */
import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const args = process.argv.slice(2);
const confirm = args.includes('--confirm');
const dbIdx = args.indexOf('--db');
const dbPath = resolve(dbIdx >= 0 && args[dbIdx + 1] ? args[dbIdx + 1] : 'apps/api/data/solucien.sqlite');

if (!existsSync(dbPath)) {
  console.error(`Database not found: ${dbPath}`);
  process.exit(1);
}

const require = createRequire(resolve('apps/api/package.json'));
const Database = require('better-sqlite3');
const db = new Database(dbPath, { readonly: !confirm });

const demoSources = db.prepare("SELECT id, org, repo FROM approved_sources WHERE org = 'demo-templates'").all();
const demoTemplates = db.prepare("SELECT id, slug, name FROM templates WHERE source_id IN (SELECT id FROM approved_sources WHERE org = 'demo-templates')").all();
const demoProjects = db.prepare("SELECT id, name FROM projects WHERE idempotency_key = 'seed-demo-project' OR template_id IN (SELECT id FROM templates WHERE source_id IN (SELECT id FROM approved_sources WHERE org = 'demo-templates'))").all();
const realCount = db.prepare("SELECT COUNT(*) n FROM approved_sources WHERE org != 'demo-templates'").get().n;

console.log(JSON.stringify({
  mode: confirm ? 'APPLY' : 'DRY_RUN',
  database: dbPath,
  demoSources: demoSources.length,
  demoTemplates: demoTemplates.length,
  demoProjects: demoProjects.length,
  preservedRealSources: realCount,
}, null, 2));

if (!confirm) {
  console.log('\nDry run only. Re-run with --confirm to create a backup and remove demo records.');
  db.close();
  process.exit(0);
}

const backupPath = `${dbPath}.bak-${Date.now()}`;
copyFileSync(dbPath, backupPath);
console.log(`Backup written to ${backupPath}`);

const tx = db.transaction(() => {
  const tplIds = demoTemplates.map((t) => t.id);
  if (tplIds.length) {
    const marks = tplIds.map(() => '?').join(',');
    db.prepare(`DELETE FROM provisioning_jobs WHERE project_id IN (SELECT id FROM projects WHERE template_id IN (${marks}))`).run(...tplIds);
    db.prepare(`DELETE FROM projects WHERE template_id IN (${marks})`).run(...tplIds);
    db.prepare(`DELETE FROM entitlements WHERE template_id IN (${marks})`).run(...tplIds);
    db.prepare(`DELETE FROM templates WHERE id IN (${marks})`).run(...tplIds);
  }
  db.prepare("DELETE FROM projects WHERE idempotency_key = 'seed-demo-project'").run();
  db.prepare("DELETE FROM approved_sources WHERE org = 'demo-templates'").run();
  db.prepare("DELETE FROM promotions WHERE code IN ('WELCOME10', 'SAVE25')").run();
  db.prepare("DELETE FROM vouchers WHERE code = 'GIFT-DEMO-50'").run();
});
tx();
db.close();
console.log('Purge completed cleanly.');
