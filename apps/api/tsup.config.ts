import { defineConfig } from 'tsup';
export default defineConfig({
  entry: ['src/server.ts', 'src/migrate.ts'], format: ['esm'], platform: 'node', target: 'node20', clean: true, sourcemap: true,
  noExternal: [/^@solucien\//], external: ['better-sqlite3'],
});
