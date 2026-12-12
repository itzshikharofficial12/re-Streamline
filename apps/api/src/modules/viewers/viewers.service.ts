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
