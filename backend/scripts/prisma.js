// Runs the Prisma CLI (migrate, studio, ...) with the connection built from the DB_* keys in .env.
// Usage: node --env-file-if-exists=.env scripts/prisma.js migrate dev

import { spawnSync } from 'node:child_process';
import { databaseUrl } from '../src/dbUrl.js';

const bin = process.platform === 'win32' ? 'prisma.cmd' : 'prisma';
const r = spawnSync(new URL(`../node_modules/.bin/${bin}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), process.argv.slice(2), {
  stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, DATABASE_URL: databaseUrl() },
});
process.exit(r.status ?? 1);
