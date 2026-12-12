import { getRedis, redisReady } from '../../lib/redis.js';

/** Published by the transcoder worker (services/media/transcoder) while a ladder is healthy. */
export interface LadderState {
  renditions: { name: string; height: number }[];
  startedAt: string;
}

export const ladderKey = (username: string) => `ladder:${username}`;

/** Looks up ladder state for several creators at once. Never throws; missing = no ladder. */
export async function getLadderStates(usernames: string[]): Promise<Map<string, LadderState>> {
  const out = new Map<string, LadderState>();
  if (usernames.length === 0) return out;
  const redis = getRedis();
  if (!redisReady()) return out;
  try {
    const values = await redis.mget(...usernames.map(ladderKey));
    values.forEach((raw, i) => {
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as LadderState;
        if (Array.isArray(parsed.renditions) && parsed.renditions.length > 0) {
          out.set(usernames[i], parsed);
        }
      } catch {
        // ignore malformed entries
      }
    });
  } catch {
    // Redis hiccup: fall back to passthrough playback
  }
  return out;
}
