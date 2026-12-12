import { prisma } from '@streamline/database';
import { config } from '../../config/env.js';
import { mediaMtx, type MediaPath } from './mediamtx.client.js';
import { clearViewers, getViewerCounts } from '../viewers/viewers.service.js';

export interface SyncDeps {
  listPaths: () => Promise<MediaPath[]>;
  /** Restrict reconciliation to these streams (tests run in parallel against one database). */
  streamIds?: string[];
  /** Defaults to the Redis viewer counts; injectable for tests. */
  viewerCounts?: (streamIds: string[]) => Promise<Map<string, number>>;
  now?: () => Date;
  graceMs?: number;
  /** A STARTING stream that never receives video is returned to OFFLINE after this long. */
  startTimeoutMs?: number;
}

export interface SyncResult {
  wentLive: string[];
  ended: string[];
  expired: string[];
}

/**
 * Reconciles stream state in the database with what the media server is actually
 * receiving. Runs periodically and is safe to run repeatedly (idempotent).
 *
 *  STARTING + video arrives          -> LIVE
 *  LIVE + publisher gone             -> mark disconnected, end after a grace period
 *  LIVE + publisher back in time     -> disconnected flag cleared (reconnect handled)
 *  STARTING + no video for too long  -> OFFLINE
 */
export async function syncStreams(deps: SyncDeps): Promise<SyncResult> {
  const now = (deps.now ?? (() => new Date()))();
  const graceMs = deps.graceMs ?? config.media.disconnectGraceMs;
  const startTimeoutMs = deps.startTimeoutMs ?? 10 * 60 * 1000;
  const result: SyncResult = { wentLive: [], ended: [], expired: [] };

  const paths = await deps.listPaths();
  const readyUsers = new Set(
    paths
      .filter((p) => p.ready && p.name.startsWith('live/'))
      .map((p) => p.name.slice('live/'.length))
  );

  const active = await prisma.stream.findMany({
    where: {
      status: { in: ['STARTING', 'LIVE'] },
      ...(deps.streamIds ? { id: { in: deps.streamIds } } : {})
    },
    include: { user: { select: { username: true } } }
  });

  for (const s of active) {
    const receiving = readyUsers.has(s.user.username);

    if (s.status === 'STARTING') {
      if (receiving) {
        await prisma.stream.update({
          where: { id: s.id },
          data: { status: 'LIVE', startedAt: now, endedAt: null, disconnectedAt: null }
        });
        result.wentLive.push(s.id);
      } else if (now.getTime() - s.updatedAt.getTime() > startTimeoutMs) {
        await prisma.stream.update({ where: { id: s.id }, data: { status: 'OFFLINE' } });
        result.expired.push(s.id);
      }
      continue;
    }

    // LIVE
    if (receiving) {
      if (s.disconnectedAt) {
        await prisma.stream.update({ where: { id: s.id }, data: { disconnectedAt: null } });
      }
    } else if (!s.disconnectedAt) {
      await prisma.stream.update({ where: { id: s.id }, data: { disconnectedAt: now } });
    } else if (now.getTime() - s.disconnectedAt.getTime() >= graceMs) {
      await prisma.stream.update({
        where: { id: s.id },
        data: { status: 'ENDED', endedAt: now, disconnectedAt: null }
      });
      result.ended.push(s.id);
      await clearViewers(s.id);
    }
  }

  // Record peak concurrent viewers for streams that are (still) live.
  const liveIds = active
    .filter((s) => s.status === 'LIVE' || result.wentLive.includes(s.id))
    .map((s) => s.id)
    .filter((id) => !result.ended.includes(id));
  if (liveIds.length > 0) {
    const counts = await (deps.viewerCounts ?? getViewerCounts)(liveIds);
    for (const [id, count] of counts) {
      if (count > 0) {
        // Conditional update: never lowers the peak, safe under concurrent syncs.
        await prisma.stream.updateMany({
          where: { id, peakViewers: { lt: count } },
          data: { peakViewers: count }
        });
      }
    }
  }
  return result;
}

/** Starts the background loop. Returns a function that stops it. */
export function startMediaSync(): () => void {
  let running = false;
  let warned = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await syncStreams({ listPaths: () => mediaMtx.listPaths() });
      warned = false;
      for (const id of r.wentLive) console.log(`[MediaSync] stream ${id} is LIVE`);
      for (const id of r.ended) console.log(`[MediaSync] stream ${id} ENDED (publisher gone)`);
    } catch (err) {
      // Media server unreachable: leave stream states untouched rather than ending them.
      if (!warned) {
        console.warn(
          '[MediaSync] media server unreachable:',
          err instanceof Error ? err.message : err
        );
        warned = true;
      }
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, config.media.syncIntervalMs);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
