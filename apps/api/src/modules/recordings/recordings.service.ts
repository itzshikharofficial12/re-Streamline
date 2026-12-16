import { prisma, Prisma } from '@streamline/database';
import { mergePreferences } from '@streamline/types';
import type {
  ChatReplayPage,
  ChatRole,
  RecordingDTO,
  RecordingListResponse,
  RecordingViewerState
} from '@streamline/types';
import { getRedis, redisReady } from '../../lib/redis.js';
import type { ListRecordingsQuery, RecordingCompleteInput } from '@streamline/validation';
import { config } from '../../config/env.js';
import { deleteObject, deletePrefix } from '../../lib/storage.js';
import { imageUrl } from '../../lib/user.js';
import { StreamError } from '../streams/streams.service.js';
import { reportError } from '../../lib/monitoring.js';

export const recordingInclude = {
  stream: {
    select: {
      thumbnailKey: true,
      isMature: true,
      paidPromotion: true,
      title: true,
      description: true,
      tags: true,
      language: true,
      peakViewers: true,
      visibility: true,
      category: { select: { id: true, slug: true, name: true } }
    }
  },
  user: { select: { id: true, username: true } },
  _count: { select: { likes: true } }
} satisfies Prisma.RecordingInclude;

type Row = Prisma.RecordingGetPayload<{ include: typeof recordingInclude }>;

/** Recordings of PUBLIC/UNLISTED streams are viewable when published; owners see everything. */
const canView = (r: Row, viewerId?: string) =>
  r.userId === viewerId ||
  (r.published && r.status === 'READY' && r.stream.visibility !== 'PRIVATE');

export function toRecordingDTO(r: Row): RecordingDTO {
  return {
    id: r.id,
    streamId: r.streamId,
    title: r.stream.title,
    category: r.stream.category,
    creator: r.user,
    status: r.status,
    published: r.published,
    renditions: r.renditions,
    durationSeconds: r.durationSeconds,
    sizeBytes: Number(r.sizeBytes),
    startedAt: r.startedAt.toISOString(),
    endedAt: r.endedAt?.toISOString() ?? null,
    playbackUrl:
      r.status === 'READY' ? `${config.media.hlsOriginUrl}/vod/${r.id}/master.m3u8` : null,
    // The creator's custom stream thumbnail wins over the auto-captured cover frame.
    thumbnailUrl: imageUrl(r.stream.thumbnailKey ?? `thumbnails/rec-${r.id}.jpg`),
    isMature: r.stream.isMature,
    paidPromotion: r.stream.paidPromotion,
    description: r.stream.description,
    tags: r.stream.tags,
    language: r.stream.language,
    viewCount: r.viewCount,
    likeCount: r._count.likes,
    peakViewers: r.stream.peakViewers
  };
}

export class RecordingsService {
  /** Public listing: READY + published recordings of PUBLIC streams. */
  async list(query: ListRecordingsQuery): Promise<RecordingListResponse> {
    const where: Prisma.RecordingWhereInput = {
      status: 'READY',
      published: true,
      stream: {
        visibility: 'PUBLIC',
        ...(query.category ? { category: { slug: query.category } } : {}),
        ...(query.q ? { title: { contains: query.q, mode: 'insensitive' } } : {})
      },
      ...(query.creator ? { user: { username: query.creator } } : {}),
      ...(query.streamId ? { streamId: query.streamId } : {}),
      ...(query.exclude ? { id: { not: query.exclude } } : {})
    };
    const [rows, total] = await prisma.$transaction([
      prisma.recording.findMany({
        where,
        include: recordingInclude,
        orderBy:
          query.sort === 'popular'
            ? [{ viewCount: 'desc' }, { startedAt: 'desc' }]
            : query.sort === 'oldest'
              ? { startedAt: 'asc' }
              : { startedAt: 'desc' },
        take: query.limit
      }),
      prisma.recording.count({ where })
    ]);
    return { recordings: rows.map(toRecordingDTO), total };
  }

  async listMine(userId: string): Promise<RecordingDTO[]> {
    const rows = await prisma.recording.findMany({
      where: { userId },
      include: recordingInclude,
      orderBy: { startedAt: 'desc' }
    });
    return rows.map(toRecordingDTO);
  }

  /** The signed-in user's recently played replays (only ones they can still watch). */
  async history(userId: string, limit = 6): Promise<RecordingDTO[]> {
    const rows = await prisma.watchHistory.findMany({
      where: { userId },
      orderBy: { lastWatchedAt: 'desc' },
      take: limit * 2,
      include: { recording: { include: recordingInclude } }
    });
    return rows
      .map((r) => r.recording)
      .filter((r) => canView(r, userId))
      .slice(0, limit)
      .map(toRecordingDTO);
  }

  private async viewable(id: string, viewerId?: string) {
    const row = await prisma.recording.findUnique({ where: { id }, include: recordingInclude });
    if (!row || !canView(row, viewerId)) {
      throw new StreamError(404, 'RECORDING_NOT_FOUND', 'Recording not found');
    }
    return row;
  }

  /**
   * Records that the user played a replay (moves it to the top of their history) and,
   * optionally, where they are now (for "resume where you left off").
   */
  async markWatched(id: string, userId: string, progressSeconds?: number): Promise<void> {
    const row = await this.viewable(id, userId);
    const me = await prisma.user.findUnique({
      where: { id: userId },
      select: { preferences: true }
    });
    // History paused (Settings → Privacy): don't record what they watch.
    if (mergePreferences(me?.preferences).privacy.historyPaused) return;
    const progress =
      progressSeconds === undefined
        ? undefined
        : Math.max(0, Math.min(Math.round(progressSeconds), row.durationSeconds || 1e9));
    await prisma.watchHistory.upsert({
      where: { userId_recordingId: { userId, recordingId: id } },
      create: { userId, recordingId: id, progressSeconds: progress ?? 0 },
      update: {
        lastWatchedAt: new Date(),
        ...(progress !== undefined ? { progressSeconds: progress } : {})
      }
    });
  }

  /** The recording plus what this viewer has done with it (liked, where they stopped). */
  async getForViewer(
    id: string,
    viewerId?: string
  ): Promise<{ recording: RecordingDTO; viewer: RecordingViewerState | null }> {
    const row = await this.viewable(id, viewerId);
    if (!viewerId) return { recording: toRecordingDTO(row), viewer: null };
    const [like, history] = await Promise.all([
      prisma.recordingLike.findUnique({
        where: { userId_recordingId: { userId: viewerId, recordingId: id } }
      }),
      prisma.watchHistory.findUnique({
        where: { userId_recordingId: { userId: viewerId, recordingId: id } }
      })
    ]);
    const p = history?.progressSeconds ?? 0;
    // Nothing to resume at the very start or the very end.
    const resumeAt = p >= 10 && (!row.durationSeconds || p < row.durationSeconds - 15) ? p : null;
    return { recording: toRecordingDTO(row), viewer: { liked: !!like, resumeAt } };
  }

  /** Counts a view at most once per viewer key (user or IP) every 6 hours. */
  async countView(id: string, viewerKey: string): Promise<number> {
    const row = await this.viewable(id);
    let fresh = true;
    if (redisReady()) {
      const set = await getRedis()
        .set(`view:${id}:${viewerKey}`, '1', 'EX', 6 * 3600, 'NX')
        .catch(() => 'OK');
      fresh = set === 'OK';
    }
    if (!fresh) return row.viewCount;
    const updated = await prisma.recording.update({
      where: { id },
      data: { viewCount: { increment: 1 } },
      select: { viewCount: true }
    });
    return updated.viewCount;
  }

  async setLike(
    id: string,
    userId: string,
    liked: boolean
  ): Promise<{ liked: boolean; likeCount: number }> {
    await this.viewable(id, userId);
    if (liked) {
      await prisma.recordingLike.upsert({
        where: { userId_recordingId: { userId, recordingId: id } },
        create: { userId, recordingId: id },
        update: {}
      });
    } else {
      await prisma.recordingLike.deleteMany({ where: { userId, recordingId: id } });
    }
    return { liked, likeCount: await prisma.recordingLike.count({ where: { recordingId: id } }) };
  }

  /** Chat messages from the broadcast, timed against the recording (for chat replay). */
  async chatReplay(
    id: string,
    viewerId: string | undefined,
    from: number,
    limit: number
  ): Promise<ChatReplayPage> {
    const row = await this.viewable(id, viewerId);
    const start = row.startedAt.getTime();
    const end = row.endedAt
      ? row.endedAt.getTime()
      : start + Math.max(row.durationSeconds, 0) * 1000 || Date.now();
    const where: Prisma.ChatMessageWhereInput = {
      streamId: row.streamId,
      deletedAt: null,
      held: false,
      createdAt: { gte: new Date(start + Math.max(0, from) * 1000), lte: new Date(end + 5000) }
    };
    const [rows, total] = await Promise.all([
      prisma.chatMessage.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        take: limit + 1,
        include: { user: { select: { id: true, username: true, role: true } } }
      }),
      prisma.chatMessage.count({
        where: { ...where, createdAt: { gte: new Date(start), lte: new Date(end + 5000) } }
      })
    ]);
    const page = rows.slice(0, limit);
    const ids = [...new Set(page.map((m) => m.userId))];
    const [mods, vips] = await Promise.all([
      prisma.channelModerator.findMany({
        where: { channelId: row.userId, userId: { in: ids } },
        select: { userId: true }
      }),
      prisma.channelVip.findMany({
        where: { channelId: row.userId, userId: { in: ids } },
        select: { userId: true }
      })
    ]);
    const modSet = new Set(mods.map((m) => m.userId));
    const vipSet = new Set(vips.map((m) => m.userId));
    const role = (u: { id: string; role: string }): ChatRole =>
      u.id === row.userId
        ? 'owner'
        : modSet.has(u.id)
          ? 'moderator'
          : u.role !== 'USER'
            ? 'admin'
            : vipSet.has(u.id)
              ? 'vip'
              : 'viewer';
    const offset = (d: Date) => Math.max(0, Math.round(((d.getTime() - start) / 1000) * 10) / 10);
    return {
      messages: page.map((m) => ({
        id: m.id,
        offsetSeconds: offset(m.createdAt),
        user: { id: m.user.id, username: m.user.username, role: role(m.user) },
        body: m.body
      })),
      nextFrom: rows.length > limit ? offset(rows[limit].createdAt) : null,
      total
    };
  }

  async clearHistory(userId: string): Promise<number> {
    return (await prisma.watchHistory.deleteMany({ where: { userId } })).count;
  }

  async get(id: string, viewerId?: string): Promise<RecordingDTO> {
    const row = await prisma.recording.findUnique({ where: { id }, include: recordingInclude });
    if (!row || !canView(row, viewerId)) {
      throw new StreamError(404, 'RECORDING_NOT_FOUND', 'Recording not found');
    }
    return toRecordingDTO(row);
  }

  private async owned(id: string, userId: string) {
    const row = await prisma.recording.findUnique({ where: { id } });
    if (!row) throw new StreamError(404, 'RECORDING_NOT_FOUND', 'Recording not found');
    if (row.userId !== userId) throw new StreamError(403, 'FORBIDDEN', 'Not your recording');
    return row;
  }

  async setPublished(id: string, userId: string, published: boolean): Promise<RecordingDTO> {
    await this.owned(id, userId);
    const row = await prisma.recording.update({
      where: { id },
      data: { published },
      include: recordingInclude
    });
    return toRecordingDTO(row);
  }

  async remove(id: string, userId: string): Promise<void> {
    const row = await this.owned(id, userId);
    if (row.status === 'RECORDING') {
      throw new StreamError(409, 'RECORDING_IN_PROGRESS', 'End the broadcast before deleting it');
    }
    await prisma.recording.delete({ where: { id } });
    await deleteObject(`thumbnails/rec-${id}.jpg`).catch(() => undefined);
    await deletePrefix(`recordings/${id}/`).catch((err) =>
      reportError(err, '[Recordings] failed to delete objects')
    );
  }

  // ---- internal (transcoder) ----------------------------------------------

  /** Returns the recording for the user's current broadcast, creating it if needed. */
  async startForUser(username: string): Promise<string | null> {
    const stream = await prisma.stream.findFirst({
      where: { user: { username }, status: { in: ['STARTING', 'LIVE'] } },
      select: { id: true, userId: true, startedAt: true, recordReplay: true }
    });
    // No live broadcast, or the creator turned replays off for this stream.
    if (!stream || !stream.recordReplay) return null;
    const existing = await prisma.recording.findFirst({
      where: { streamId: stream.id, status: 'RECORDING' },
      orderBy: { createdAt: 'desc' }
    });
    if (existing) return existing.id;
    const created = await prisma.recording.create({
      data: {
        streamId: stream.id,
        userId: stream.userId,
        startedAt: stream.startedAt ?? new Date()
      }
    });
    return created.id;
  }

  /**
   * Marks a recording finished once its broadcast has really ended. Returns 'still-live'
   * while the same broadcast is still live (the creator may be reconnecting).
   */
  async complete(
    id: string,
    stats: RecordingCompleteInput
  ): Promise<{ result: 'done' | 'still-live' | 'gone'; recording?: RecordingDTO }> {
    const rec = await prisma.recording.findUnique({
      where: { id },
      include: { stream: { select: { status: true, startedAt: true, endedAt: true } } }
    });
    if (!rec) return { result: 'gone' };
    if (rec.status !== 'RECORDING') return { result: 'done' };
    const sameBroadcastLive =
      (rec.stream.status === 'LIVE' || rec.stream.status === 'STARTING') &&
      !(rec.stream.startedAt && rec.stream.startedAt > rec.createdAt);
    if (sameBroadcastLive) return { result: 'still-live' };
    const row = await prisma.recording.update({
      where: { id },
      data: {
        status: stats.durationSeconds > 0 ? 'READY' : 'FAILED',
        durationSeconds: stats.durationSeconds,
        sizeBytes: BigInt(stats.sizeBytes),
        renditions: stats.renditions,
        endedAt: rec.stream.endedAt ?? new Date()
      },
      include: recordingInclude
    });
    return { result: 'done', recording: toRecordingDTO(row) };
  }

  /** Recordings whose broadcast ended long ago but were never completed (worker down). */
  async failStale(olderThanMs = 30 * 60 * 1000): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanMs);
    const res = await prisma.recording.updateMany({
      where: {
        status: 'RECORDING',
        stream: { status: { notIn: ['STARTING', 'LIVE'] }, updatedAt: { lt: cutoff } }
      },
      data: { status: 'FAILED' }
    });
    return res.count;
  }
}

export const recordingsService = new RecordingsService();
