import { prisma } from '@streamline/database';
import { config } from '../../config/env.js';
import { hasVideo, mediaMtx, type MediaPath } from './mediamtx.client.js';
import { clearViewers, getViewerCounts } from '../viewers/viewers.service.js';
import { onStreamLive } from '../notifications/notifications.service.js';
import { recordingsService } from '../recordings/recordings.service.js';
import { logger, reportError, errMessage } from '../../lib/monitoring.js';

export interface SyncDeps {
  listPaths: () => Promise<MediaPath[]>;
  /** Restrict reconciliation to these streams (tests run in parallel against one database). */
  streamIds?: string[];
  /** Defaults to the Redis viewer counts; injectable for tests. */
  viewerCounts?: (streamIds: string[]) => Promise<Map<string, number>>;
  /** Called once when a stream goes LIVE (follower notifications by default). */
  onLive?: (streamId: string) => Promise<unknown>;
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
  const reconnects = new Map<string, number>();

  const paths = await deps.listPaths();
  // username -> whether the media server receives video for that path
  const readyUsers = new Map(
    paths
      .filter((p) => p.ready && p.name.startsWith('live/'))
      .map((p) => [p.name.slice('live/'.length), hasVideo(p)] as const)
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
    // Audio-only: the publisher is connected but no video track reached the media server.
    const videoMissing = receiving && !readyUsers.get(s.user.username);

    if (s.status === 'STARTING') {
      if (receiving) {
        await prisma.stream.update({
          where: { id: s.id },
          data: {
            status: 'LIVE',
            startedAt: now,
            endedAt: null,
            disconnectedAt: null,
            videoMissing
          }
        });
        result.wentLive.push(s.id);
      } else if (now.getTime() - s.updatedAt.getTime() > startTimeoutMs) {
        await prisma.stream.update({
          where: { id: s.id },
          data: { status: 'OFFLINE', publishSession: null, videoMissing: false }
        });
        result.expired.push(s.id);
      }
      continue;
    }

    // LIVE
    if (receiving) {
      if (s.disconnectedAt || s.videoMissing !== videoMissing) {
        await prisma.stream.update({
          where: { id: s.id },
          data: { disconnectedAt: null, videoMissing }
        });
      }
    } else if (!s.disconnectedAt) {
      await prisma.stream.update({ where: { id: s.id }, data: { disconnectedAt: now } });
      reconnects.set(s.id, (reconnects.get(s.id) ?? 0) + 1);
    } else if (now.getTime() - s.disconnectedAt.getTime() >= graceMs) {
      await prisma.stream.update({
        where: { id: s.id },
        data: {
          status: 'ENDED',
          endedAt: now,
          disconnectedAt: null,
          publishSession: null,
          videoMissing: false
        }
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
  for (const id of result.wentLive) {
    await (deps.onLive ?? onStreamLive)(id).catch((err) =>
      reportError(err, '[MediaSync] live notifications failed')
    );
  }

  if (liveIds.length > 0) {
    const counts = await (deps.viewerCounts ?? getViewerCounts)(liveIds);
    // Per-minute analytics bucket (only when counts are available, i.e. Redis is up).
    const bucket = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
    for (const [id, count] of counts) {
      await prisma.$executeRaw`
        INSERT INTO stream_metric_buckets
          (stream_id, bucket_start, viewers_max, viewers_sum, samples, reconnects)
        VALUES (${id}, ${bucket}, ${count}, ${count}, 1, ${reconnects.get(id) ?? 0})
        ON CONFLICT (stream_id, bucket_start) DO UPDATE SET
          viewers_max = GREATEST(stream_metric_buckets.viewers_max, EXCLUDED.viewers_max),
          viewers_sum = stream_metric_buckets.viewers_sum + EXCLUDED.viewers_sum,
          samples = stream_metric_buckets.samples + 1,
          reconnects = stream_metric_buckets.reconnects + EXCLUDED.reconnects`;
    }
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

  let ticks = 0;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      if (ticks++ % 30 === 0) {
        const failed = await recordingsService.failStale().catch(() => 0);
        if (failed) logger.info(`[MediaSync] marked ${failed} stale recording(s) as failed`);
      }
      const r = await syncStreams({ listPaths: () => mediaMtx.listPaths() });
      warned = false;
      for (const id of r.wentLive) logger.info(`[MediaSync] stream ${id} is LIVE`);
      for (const id of r.ended) logger.info(`[MediaSync] stream ${id} ENDED (publisher gone)`);
    } catch (err) {
      // Media server unreachable: leave stream states untouched rather than ending them.
      if (!warned) {
        logger.warn({ err: errMessage(err) }, '[MediaSync] media server unreachable');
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
