import type { Redis } from 'ioredis';

/**
 * Per-user chat limits backed by Redis so they hold across realtime instances. If Redis is
 * unavailable, an in-process fallback keeps limits working on a single instance.
 */
export class ChatLimits {
  private local = new Map<string, { count: number; resetAt: number }>();
  private localSlow = new Map<string, number>();

  constructor(
    private readonly redis: Redis | null,
    private readonly count: number,
    private readonly windowMs: number
  ) {}

  private ready() {
    return this.redis?.status === 'ready';
  }

  /** Spam protection. Returns 0 if allowed, otherwise ms until the next message is allowed. */
  async rateLimit(channelId: string, userId: string): Promise<number> {
    const key = `chat:rl:${channelId}:${userId}`;
    if (this.ready()) {
      const [[, n], [, ttl]] = (await this.redis!.multi().incr(key).pttl(key).exec()) as [
        [null, number],
        [null, number]
      ];
      if (ttl < 0) await this.redis!.pexpire(key, this.windowMs);
      return n > this.count ? Math.max(ttl, 1) : 0;
    }
    const now = Date.now();
    const entry = this.local.get(key);
    if (!entry || now > entry.resetAt) {
      this.local.set(key, { count: 1, resetAt: now + this.windowMs });
      return 0;
    }
    entry.count += 1;
    return entry.count > this.count ? entry.resetAt - now : 0;
  }

  /** Slow mode: one message per `seconds`. Returns 0 if allowed, otherwise ms to wait. */
  async slowMode(channelId: string, userId: string, seconds: number): Promise<number> {
    if (seconds <= 0) return 0;
    const key = `chat:slow:${channelId}:${userId}`;
    const ms = seconds * 1000;
    if (this.ready()) {
      const set = await this.redis!.set(key, '1', 'PX', ms, 'NX');
      if (set === 'OK') return 0;
      return Math.max(await this.redis!.pttl(key), 1);
    }
    const now = Date.now();
    const until = this.localSlow.get(key) ?? 0;
    if (now < until) return until - now;
    this.localSlow.set(key, now + ms);
    return 0;
  }
}

const LINK =
  /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|io|gg|tv|dev|app|xyz|co|ly|me|ru|info|link|site)\b/i;
export const containsLink = (text: string) => LINK.test(text);
