import { prisma, Prisma } from '@streamline/database';
import type { RecordingDTO, RecordingListResponse } from '@streamline/types';
import type { ListRecordingsQuery, RecordingCompleteInput } from '@streamline/validation';
import { config } from '../../config/env.js';
import { deleteObject, deletePrefix } from '../../lib/storage.js';
import { imageUrl } from '../../lib/user.js';
import { StreamError } from '../streams/streams.service.js';
import { reportError } from '../../lib/monitoring.js';

const include = {
  stream: {
    select: {
      thumbnailKey: true,
      isMature: true,
      paidPromotion: true,
      title: true,
      visibility: true,
      category: { select: { id: true, slug: true, name: true } }
    }
  },
  user: { select: { id: true, username: true } }
} satisfies Prisma.RecordingInclude;

type Row = Prisma.RecordingGetPayload<{ include: typeof include }>;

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
    paidPromotion: r.stream.paidPromotion
  };
}

export class RecordingsService {
  /** Public listing: READY + published recordings of PUBLIC streams. */
  async list(query: ListRecordingsQuery): Promise<RecordingListResponse> {
    const where: Prisma.RecordingWhereInput = {
      status: 'READY',
      published: true,
      stream: { visibility: 'PUBLIC' },
      ...(query.creator ? { user: { username: query.creator } } : {}),
      ...(query.streamId ? { streamId: query.streamId } : {})
    };
    const [rows, total] = await prisma.$transaction([
      prisma.recording.findMany({
        where,
        include,
        orderBy: { startedAt: 'desc' },
        take: query.limit
      }),
      prisma.recording.count({ where })
    ]);
    return { recordings: rows.map(toRecordingDTO), total };
  }

  async listMine(userId: string): Promise<RecordingDTO[]> {
    const rows = await prisma.recording.findMany({
      where: { userId },
      include,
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
      include: { recording: { include } }
    });
    return rows
      .map((r) => r.recording)
      .filter((r) => canView(r, userId))
      .slice(0, limit)
      .map(toRecordingDTO);
  }

  /** Records that the user played a replay (moves it to the top of their history). */
  async markWatched(id: string, userId: string): Promise<void> {
    const row = await prisma.recording.findUnique({ where: { id }, include });
    if (!row || !canView(row, userId)) {
      throw new StreamError(404, 'RECORDING_NOT_FOUND', 'Recording not found');
    }
    await prisma.watchHistory.upsert({
      where: { userId_recordingId: { userId, recordingId: id } },
      create: { userId, recordingId: id },
      update: { lastWatchedAt: new Date() }
    });
  }

  async clearHistory(userId: string): Promise<number> {
    return (await prisma.watchHistory.deleteMany({ where: { userId } })).count;
  }

  async get(id: string, viewerId?: string): Promise<RecordingDTO> {
    const row = await prisma.recording.findUnique({ where: { id }, include });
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
    const row = await prisma.recording.update({ where: { id }, data: { published }, include });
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
      include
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
