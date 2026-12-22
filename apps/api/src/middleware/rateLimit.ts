import type { Request, Response, NextFunction } from 'express';
import { getRedis, redisReady } from '../lib/redis.js';

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  message?: string;
}

/**
 * Fixed-window rate limiter keyed by route + client IP.
 *
 * Counters live in Redis (`rl:<route>:<ip>`) so limits hold across API instances; when Redis
 * is unavailable — and in tests, where every test file runs its own process — an in-process
 * store is used instead.
 */
export function createRateLimiter(options: RateLimitOptions) {
  const store = new Map<string, RateLimitRecord>();

  // Periodically clean up expired in-memory entries every 5 minutes
  setInterval(
    () => {
      const now = Date.now();
      for (const [key, value] of store.entries()) {
        if (now > value.resetAt) store.delete(key);
      }
    },
    5 * 60 * 1000
  ).unref();

  const local = (key: string, now: number): { count: number; resetAt: number } => {
    const record = store.get(key);
    if (!record || now > record.resetAt) {
      const fresh = { count: 1, resetAt: now + options.windowMs };
      store.set(key, fresh);
      return fresh;
    }
    record.count += 1;
    return record;
  };

  const shared = async (key: string, now: number): Promise<{ count: number; resetAt: number }> => {
    const redisKey = `rl:${key}`;
    const results = await getRedis().multi().incr(redisKey).pttl(redisKey).exec();
    const count = Number(results?.[0]?.[1] ?? 1);
    let ttl = Number(results?.[1]?.[1] ?? -1);
    if (ttl < 0) {
      await getRedis().pexpire(redisKey, options.windowMs);
      ttl = options.windowMs;
    }
    return { count, resetAt: now + ttl };
  };

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // Client IP as resolved by Express: X-Forwarded-For is only honoured from trusted proxies
    // (TRUST_PROXY), so a client cannot dodge limits by sending its own header.
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${req.baseUrl || ''}${req.path}:${ip}`;
    const now = Date.now();

    let record: { count: number; resetAt: number };
    if (process.env.NODE_ENV !== 'test' && redisReady()) {
      try {
        record = await shared(key, now);
      } catch {
        record = local(key, now);
      }
    } else {
      record = local(key, now);
    }

    if (record.count > options.max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      res.setHeader('Retry-After', retryAfterSeconds);
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: options.message || 'Too many requests. Please try again later.'
        }
      });
      return;
    }

    next();
  };
}
