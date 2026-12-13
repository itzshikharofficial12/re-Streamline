import { Redis } from 'ioredis';
import { config } from '../config/env.js';
import { logger, errMessage } from './monitoring.js';

let client: Redis | null = null;
let warned = false;

/**
 * Shared Redis connection (lazy). Callers must treat Redis as optional: when it is not
 * connected they should fall back rather than wait, so a Redis outage degrades features
 * (e.g. multi-quality playback) instead of failing requests.
 */
export function getRedis(): Redis {
  if (!client) {
    client = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (attempt) => Math.min(attempt * 500, 5000)
    });
    client.on('ready', () => {
      warned = false;
    });
    client.on('error', (err) => {
      if (!warned) logger.warn({ err: errMessage(err) }, '[Redis] unavailable');
      warned = true;
    });
  }
  return client;
}

export const redisReady = (): boolean => client?.status === 'ready';

/** Resolves once connected (or after the timeout). Used by tests and startup. */
export async function waitForRedis(timeoutMs = 3000): Promise<boolean> {
  const r = getRedis();
  if (r.status === 'ready') return true;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    r.once('ready', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

export async function closeRedis(): Promise<void> {
  if (client) {
    client.disconnect();
    client = null;
  }
}
