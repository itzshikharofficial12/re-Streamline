import { config } from '../../config/env.js';
import { getRedis, redisReady } from '../../lib/redis.js';

/**
 * Live viewer counts (ADR-0002 decision 6 / ADR-0005).
 *
 * Each LIVE stream has a Redis sorted set `viewers:<streamId>`; members are viewer keys
 * (`u:<userId>` for signed-in viewers, `a:<clientId>` for anonymous tabs) scored by the
 * time of their last heartbeat. A viewer counts while their last heartbeat is inside the
 * window, so viewers that vanish without saying goodbye drop out on their own.
 */
const key = (streamId: string) => `viewers:${streamId}`;

/** Per-stream, per-day HyperLogLog of viewer keys (unique viewers for analytics). */
export const uniqueKey = (streamId: string, day: Date) =>
  `uv:${streamId}:${day.toISOString().slice(0, 10)}`;
const UNIQUE_TTL_SECONDS = 400 * 24 * 3600;

export async function recordHeartbeat(
  streamId: string,
  viewerKey: string,
  now = Date.now()
): Promise<number | null> {
  if (!redisReady()) return null;
  try {
    const results = await getRedis()
      .multi()
      .zadd(key(streamId), now, viewerKey)
      .zremrangebyscore(key(streamId), 0, now - config.viewers.windowMs)
      .pexpire(key(streamId), config.viewers.windowMs * 4)
      .zcard(key(streamId))
      .pfadd(uniqueKey(streamId, new Date(now)), viewerKey)
      .expire(uniqueKey(streamId, new Date(now)), UNIQUE_TTL_SECONDS)
      .exec();
    const count = results?.[3]?.[1];
    return typeof count === 'number' ? count : null;
  } catch {
    return null;
  }
}

/** Current viewer counts for several streams in one round trip. Missing/unavailable = 0. */
export async function getViewerCounts(
  streamIds: string[],
  now = Date.now()
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (streamIds.length === 0 || !redisReady()) return out;
  try {
    const pipeline = getRedis().pipeline();
    for (const id of streamIds) pipeline.zcount(key(id), now - config.viewers.windowMs, '+inf');
    const results = await pipeline.exec();
    results?.forEach(([err, value], i) => {
      if (!err && typeof value === 'number') out.set(streamIds[i], value);
    });
  } catch {
    // fall back to zero counts
  }
  return out;
}

/** Forget all viewers of a stream (used when a broadcast ends). */
export async function clearViewers(streamId: string): Promise<void> {
  if (!redisReady()) return;
  await getRedis()
    .del(key(streamId))
    .catch(() => undefined);
}

/** Unique viewers across the given streams and days (HyperLogLog union). */
export async function countUniqueViewers(streamIds: string[], days: Date[]): Promise<number> {
  if (streamIds.length === 0 || days.length === 0 || !redisReady()) return 0;
  const keys = streamIds.flatMap((id) => days.map((d) => uniqueKey(id, d)));
  try {
    let total = 0;
    // PFCOUNT over many keys is a union; chunk to keep commands reasonable.
    if (keys.length <= 2000) return await getRedis().pfcount(...keys);
    const tmp = `uv:tmp:${Date.now()}:${Math.random()}`;
    for (let i = 0; i < keys.length; i += 2000)
      await getRedis().pfmerge(tmp, ...keys.slice(i, i + 2000));
    total = await getRedis().pfcount(tmp);
    await getRedis().del(tmp);
    return total;
  } catch {
    return 0;
  }
}
