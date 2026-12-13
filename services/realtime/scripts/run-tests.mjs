#!/usr/bin/env node
/**
 * Runs the realtime integration tests against a dedicated database (`<db>_test`), so tests never
 * share data with a running dev server (whose media sync loop would otherwise touch test
 * streams mid-test). Applies migrations first, then runs node:test via tsx.
 *
 * Override with TEST_DATABASE_URL. Extra args are passed to the test runner.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
dotenv.config({ path: path.join(root, '.env') });

function testUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL (or TEST_DATABASE_URL) must be set');
  const url = new URL(process.env.DATABASE_URL);
  const db = url.pathname.replace(/^\//, '') || 'streamline';
  url.pathname = `/${db.endsWith('_test') ? db : `${db}_test`}`;
  return url.toString();
}

const env = { ...process.env, DATABASE_URL: testUrl(), NODE_ENV: 'test' };
const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, {
    cwd,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

console.log(`[tests] database: ${new URL(env.DATABASE_URL).pathname.slice(1)}`);
// The API and realtime suites run in parallel (turbo) and both may try to create the test
// database on a fresh machine; the loser fails with "unique constraint (datname)". Retry.
for (let attempt = 1; ; attempt++) {
  const r = spawnSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: path.join(root, 'packages/database'),
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });
  if (r.status === 0) break;
  if (attempt >= 3) process.exit(r.status ?? 1);
  console.log(`[tests] migrate failed (attempt ${attempt}), retrying…`);
  await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
}
run(
  'pnpm',
  [
    'exec',
    'tsx',
    '--test',
    // End the run once all tests finish, even if a library left a handle open.
    '--test-force-exit',
    ...(process.argv.slice(2).length ? process.argv.slice(2) : ['tests/**/*.test.ts'])
  ],
  path.resolve(here, '..')
);
