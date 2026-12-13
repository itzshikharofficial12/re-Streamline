/**
 * Creates load-test accounts directly in the database (bypassing signup rate limits),
 * issues access tokens, and prepares N live-ready streams with stream keys.
 *
 *   pnpm --filter @streamline/load-tests seed -- --streams 6 --viewers 200
 *   pnpm --filter @streamline/load-tests seed -- --cleanup
 */
import crypto from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { prisma } from '@streamline/database';
import { signAccessToken } from '@streamline/auth';
import { env, PREFIX, stateFile } from './env.js';

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};

async function cleanup() {
  const res = await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } });
  console.log(`removed ${res.count} load-test users (and their streams, chat, recordings rows)`);
}

async function main() {
  if (process.argv.includes('--cleanup')) return cleanup();
  const streams = arg('streams', 4);
  const viewers = arg('viewers', 100);
  const run = Date.now().toString(36).slice(-5);
  const hash = 'load-test-account-no-password-login';

  const mk = async (kind: string, i: number) => {
    const username = `${PREFIX}${kind}${i}_${run}`;
    const user = await prisma.user.create({
      data: { email: `${username}@load.test`, username, passwordHash: hash }
    });
    const token = await signAccessToken(
      { userId: user.id, email: user.email, username },
      { ...env.jwt, expiresIn: '2h' }
    );
    return { id: user.id, username, token };
  };

  const broadcasters = [];
  for (let i = 0; i < streams; i++) {
    const u = await mk('c', i);
    const key = `sk_${crypto.randomBytes(24).toString('base64url')}`;
    await prisma.streamKey.create({
      data: {
        userId: u.id,
        keyHash: crypto.createHash('sha256').update(key).digest('hex'),
        keyPrefix: key.slice(0, 8)
      }
    });
    const stream = await prisma.stream.create({
      data: { userId: u.id, title: `Load test stream ${i}`, status: 'STARTING' }
    });
    broadcasters.push({ ...u, key, streamId: stream.id });
  }
  const audience = [];
  for (let i = 0; i < viewers; i++) audience.push(await mk('v', i));

  await writeFile(stateFile, JSON.stringify({ run, broadcasters, audience }, null, 2));
  console.log(`seeded ${streams} broadcasters and ${viewers} viewers -> ${stateFile}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
