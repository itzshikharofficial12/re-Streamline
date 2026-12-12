import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../../.env') });
dotenv.config();

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

const jwtSecret =
  process.env.JWT_SECRET ||
  'streamline_dev_secret_key_needs_to_be_at_least_32_characters_long_min_256_bits';
if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || jwtSecret.length < 32)) {
  throw new Error('FATAL: JWT_SECRET must be set and be at least 32 characters in production');
}

export const config = {
  port: num(process.env.REALTIME_PORT, 4002),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  jwt: {
    secret: jwtSecret,
    issuer: process.env.JWT_ISSUER || 'streamline',
    audience: process.env.JWT_AUDIENCE || 'streamline-app'
  },
  chat: {
    historySize: 50,
    /** Max messages per user per channel within the window (owners/mods included). */
    rateLimitCount: num(process.env.CHAT_RATE_LIMIT_COUNT, 5),
    rateLimitWindowMs: num(process.env.CHAT_RATE_LIMIT_WINDOW_MS, 10_000),
    flushIntervalMs: num(process.env.CHAT_FLUSH_INTERVAL_MS, 300),
    cacheTtlMs: 10_000
  }
};
