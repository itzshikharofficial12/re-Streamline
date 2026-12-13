import { prisma, Prisma } from '@streamline/database';
import type {
  AnalyticsDayPoint,
  AnalyticsMinutePoint,
  AnalyticsOverview,
  AnalyticsRange,
  AnalyticsStreamRow,
  AnalyticsTotals,
  StreamAnalytics
} from '@streamline/types';
import { countUniqueViewers } from '../viewers/viewers.service.js';
import { StreamError } from '../streams/streams.service.js';

const DAY = 24 * 3600 * 1000;
/** Gap between minute buckets that separates two broadcasts. */
const BROADCAST_GAP = "interval '5 minutes'";

const startOfDay = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const round1 = (n: number) => Math.round(n * 10) / 10;

function daysBetween(from: Date, to: Date): Date[] {
  const out: Date[] = [];
  for (let d = startOfDay(from); d <= to; d = new Date(d.getTime() + DAY)) out.push(d);
  return out;
}

interface BucketAgg {
  live_minutes: number;
  peak: number;
  viewer_minutes: number;
  reconnects: number;
}

/**
 * Creator analytics (ADR-0007): audience from per-minute buckets written by the media sync
 * loop, unique viewers from Redis HyperLogLogs, engagement from chat messages and follows.
 */
export class AnalyticsService {
  private async aggregates(
    streamIds: string[],
    from: Date | null,
    to: Date | null
  ): Promise<BucketAgg> {
    if (streamIds.length === 0)
      return { live_minutes: 0, peak: 0, viewer_minutes: 0, reconnects: 0 };
    const [row] = await prisma.$queryRaw<BucketAgg[]>`
      SELECT count(*)::int AS live_minutes,
             coalesce(max(viewers_max), 0)::int AS peak,
             coalesce(sum(viewers_sum::float / greatest(samples, 1)), 0)::float AS viewer_minutes,
             coalesce(sum(reconnects), 0)::int AS reconnects
      FROM stream_metric_buckets
      WHERE stream_id IN (${Prisma.join(streamIds)})
        AND (${from}::timestamp IS NULL OR bucket_start >= ${from})
        AND (${to}::timestamp IS NULL OR bucket_start <= ${to})`;
    return row;
  }

  private async broadcasts(streamIds: string[], from: Date | null): Promise<number> {
    if (streamIds.length === 0) return 0;
    const [row] = await prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM (
        SELECT bucket_start,
               lag(bucket_start) OVER (PARTITION BY stream_id ORDER BY bucket_start) AS prev
        FROM stream_metric_buckets
        WHERE stream_id IN (${Prisma.join(streamIds)})
          AND (${from}::timestamp IS NULL OR bucket_start >= ${from})
      ) t
      WHERE prev IS NULL OR bucket_start - prev > ${Prisma.raw(BROADCAST_GAP)}`;
    return row.n;
  }

  private async chat(streamIds: string[], from: Date | null, to: Date | null) {
    if (streamIds.length === 0) return { messages: 0, chatters: 0 };
    const where: Prisma.ChatMessageWhereInput = {
      streamId: { in: streamIds },
      deletedAt: null,
      createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) }
    };
    const [messages, chatters] = await Promise.all([
      prisma.chatMessage.count({ where }),
      prisma.chatMessage.groupBy({ by: ['userId'], where }).then((g) => g.length)
    ]);
    return { messages, chatters };
  }

  private totals(
    agg: BucketAgg,
    broadcasts: number,
    unique: number,
    chat: { messages: number; chatters: number },
    newFollowers: number
  ): AnalyticsTotals {
    return {
      broadcasts,
      liveMinutes: agg.live_minutes,
      peakViewers: agg.peak,
      viewerMinutes: round1(agg.viewer_minutes),
      uniqueViewers: unique,
      avgWatchMinutes: unique > 0 ? round1(agg.viewer_minutes / unique) : 0,
      chatMessages: chat.messages,
      chatters: chat.chatters,
      newFollowers,
      reconnects: agg.reconnects
    };
  }

  async overview(userId: string, range: AnalyticsRange): Promise<AnalyticsOverview> {
    const now = new Date();
    const from = range === 'all' ? null : new Date(now.getTime() - (range === '7d' ? 7 : 30) * DAY);
    const streams = await prisma.stream.findMany({
      where: { userId },
      select: { id: true, title: true }
    });
    const ids = streams.map((s) => s.id);

    const [agg, broadcasts, chat, newFollowers, first] = await Promise.all([
      this.aggregates(ids, from, null),
      this.broadcasts(ids, from),
      this.chat(ids, from, null),
      prisma.follow.count({
        where: { followingId: userId, ...(from ? { createdAt: { gte: from } } : {}) }
      }),
      ids.length
        ? prisma.streamMetricBucket.findFirst({
            where: { streamId: { in: ids } },
            orderBy: { bucketStart: 'asc' },
            select: { bucketStart: true }
          })
        : null
    ]);

    const rangeStart = from ?? first?.bucketStart ?? new Date(now.getTime() - 7 * DAY);
    const days = daysBetween(
      new Date(Math.max(rangeStart.getTime(), now.getTime() - 365 * DAY)),
      now
    );
    const unique = await countUniqueViewers(ids, days);

    // Per-day series
    const dayRows = ids.length
      ? await prisma.$queryRaw<{ day: Date; viewer_minutes: number; peak: number }[]>`
          SELECT date_trunc('day', bucket_start) AS day,
                 sum(viewers_sum::float / greatest(samples, 1))::float AS viewer_minutes,
                 max(viewers_max)::int AS peak
          FROM stream_metric_buckets
          WHERE stream_id IN (${Prisma.join(ids)}) AND bucket_start >= ${days[0]}
          GROUP BY 1`
      : [];
    const chatDays = ids.length
      ? await prisma.$queryRaw<{ day: Date; n: number }[]>`
          SELECT date_trunc('day', created_at) AS day, count(*)::int AS n
          FROM chat_messages
          WHERE stream_id IN (${Prisma.join(ids)}) AND deleted_at IS NULL AND created_at >= ${days[0]}
          GROUP BY 1`
      : [];
    const followDays = await prisma.$queryRaw<{ day: Date; n: number }[]>`
      SELECT date_trunc('day', created_at) AS day, count(*)::int AS n
      FROM follows WHERE following_id = ${userId} AND created_at >= ${days[0]}
      GROUP BY 1`;
    const byDay = new Map<string, AnalyticsDayPoint>(
      days.map((d) => [
        dayKey(d),
        { date: dayKey(d), viewerMinutes: 0, peakViewers: 0, chatMessages: 0, newFollowers: 0 }
      ])
    );
    for (const r of dayRows) {
      const p = byDay.get(dayKey(r.day));
      if (p) {
        p.viewerMinutes = round1(r.viewer_minutes);
        p.peakViewers = r.peak;
      }
    }
    for (const r of chatDays) {
      const p = byDay.get(dayKey(r.day));
      if (p) p.chatMessages = r.n;
    }
    for (const r of followDays) {
      const p = byDay.get(dayKey(r.day));
      if (p) p.newFollowers = r.n;
    }

    // Per-stream table
    const perStream = ids.length
      ? await prisma.$queryRaw<
          {
            stream_id: string;
            live_minutes: number;
            peak: number;
            viewer_minutes: number;
            last: Date;
          }[]
        >`
          SELECT stream_id, count(*)::int AS live_minutes, max(viewers_max)::int AS peak,
                 sum(viewers_sum::float / greatest(samples, 1))::float AS viewer_minutes,
                 max(bucket_start) AS last
          FROM stream_metric_buckets
          WHERE stream_id IN (${Prisma.join(ids)})
            AND (${from}::timestamp IS NULL OR bucket_start >= ${from})
          GROUP BY stream_id`
      : [];
    const chatPerStream = ids.length
      ? await prisma.chatMessage.groupBy({
          by: ['streamId'],
          where: {
            streamId: { in: ids },
            deletedAt: null,
            ...(from ? { createdAt: { gte: from } } : {})
          },
          _count: { _all: true }
        })
      : [];
    const chatMap = new Map(chatPerStream.map((c) => [c.streamId, c._count._all]));
    const titles = new Map(streams.map((s) => [s.id, s.title]));
    const rows: AnalyticsStreamRow[] = perStream
      .map((r) => ({
        streamId: r.stream_id,
        title: titles.get(r.stream_id) ?? '',
        lastLiveAt: r.last.toISOString(),
        liveMinutes: r.live_minutes,
        peakViewers: r.peak,
        viewerMinutes: round1(r.viewer_minutes),
        chatMessages: chatMap.get(r.stream_id) ?? 0
      }))
      .sort((a, b) => (b.lastLiveAt ?? '').localeCompare(a.lastLiveAt ?? ''));

    return {
      range,
      totals: this.totals(agg, broadcasts, unique, chat, newFollowers),
      days: [...byDay.values()],
      streams: rows
    };
  }

  /** Minute-by-minute view of a stream's latest broadcast (owner only). */
  async stream(userId: string, streamId: string): Promise<StreamAnalytics> {
    const stream = await prisma.stream.findUnique({
      where: { id: streamId },
      select: { id: true, userId: true, title: true }
    });
    if (!stream || stream.userId !== userId) {
      throw new StreamError(404, 'STREAM_NOT_FOUND', 'Stream not found');
    }
    const recent = await prisma.streamMetricBucket.findMany({
      where: { streamId },
      orderBy: { bucketStart: 'desc' },
      take: 24 * 60
    });
    // Walk back to the start of the latest broadcast (gap > 5 min ends it).
    const run: typeof recent = [];
    for (const b of recent) {
      const prev = run.at(-1);
      if (prev && prev.bucketStart.getTime() - b.bucketStart.getTime() > 5 * 60 * 1000) break;
      run.push(b);
    }
    run.reverse();
    const from = run[0]?.bucketStart ?? null;
    const to = run.at(-1) ? new Date(run.at(-1)!.bucketStart.getTime() + 60_000) : null;

    const chatMinutes =
      from && to
        ? await prisma.$queryRaw<{ minute: Date; n: number }[]>`
            SELECT date_trunc('minute', created_at) AS minute, count(*)::int AS n
            FROM chat_messages
            WHERE stream_id = ${streamId} AND deleted_at IS NULL
              AND created_at >= ${from} AND created_at < ${to}
            GROUP BY 1`
        : [];
    const chatMap = new Map(chatMinutes.map((c) => [c.minute.toISOString(), c.n]));
    const minutes: AnalyticsMinutePoint[] = run.map((b) => ({
      minute: b.bucketStart.toISOString(),
      viewersAvg: round1(b.viewersSum / Math.max(b.samples, 1)),
      viewersMax: b.viewersMax,
      chatMessages: chatMap.get(b.bucketStart.toISOString()) ?? 0,
      reconnects: b.reconnects
    }));

    const [agg, chat, newFollowers] = await Promise.all([
      from ? this.aggregates([streamId], from, to) : this.aggregates([], null, null),
      from && to ? this.chat([streamId], from, to) : Promise.resolve({ messages: 0, chatters: 0 }),
      from && to
        ? prisma.follow.count({ where: { followingId: userId, createdAt: { gte: from, lte: to } } })
        : Promise.resolve(0)
    ]);
    const unique = from && to ? await countUniqueViewers([streamId], daysBetween(from, to)) : 0;
    return {
      streamId,
      title: stream.title,
      totals: this.totals(agg, run.length ? 1 : 0, unique, chat, newFollowers),
      minutes
    };
  }
}

export const analyticsService = new AnalyticsService();
