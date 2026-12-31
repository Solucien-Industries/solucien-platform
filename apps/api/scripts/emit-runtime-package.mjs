// Emits dist/package.json containing only third-party runtime dependencies (workspace packages are bundled).
import { readFileSync, writeFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const deps = Object.fromEntries(Object.entries(pkg.dependencies).filter(([k]) => !k.startsWith('@solucien/')));
writeFileSync(new URL('../dist/package.json', import.meta.url), JSON.stringify({ name: 'solucien-api-runtime', private: true, type: 'module', dependencies: deps }, null, 2));
console.info('Emitted dist/package.json with', Object.keys(deps).length, 'dependencies');
