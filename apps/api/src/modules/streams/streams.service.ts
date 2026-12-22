import crypto from 'node:crypto';
import { prisma, Prisma } from '@streamline/database';
import { signPublishToken } from '@streamline/auth';
import { config } from '../../config/env.js';
import { liveThumbnailKey, signedLivePath } from '../../lib/mediaSign.js';
import { mediaMtx } from '../media/mediamtx.client.js';
import { imageUrl } from '../../lib/user.js';
import { imageType } from '../../lib/image.js';
import { deleteObject, putObject } from '../../lib/storage.js';
import { getLadderStates, type LadderState } from '../media/ladder.state.js';
import { clearViewers, getViewerCounts, recordHeartbeat } from '../viewers/viewers.service.js';
import type {
  CreateStreamInput,
  GoLiveInput,
  ListStreamsQuery,
  UpdateStreamInput
} from '@streamline/validation';
import type {
  GoLiveResponse,
  StreamDTO,
  StreamKeyInfo,
  StreamKeyIssued,
  StreamListResponse
} from '@streamline/types';

export class StreamError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
    this.name = 'StreamError';
  }
}

const streamInclude = {
  category: { select: { id: true, slug: true, name: true } },
  user: { select: { id: true, username: true } }
} satisfies Prisma.StreamInclude;

type StreamRow = Prisma.StreamGetPayload<{ include: typeof streamInclude }>;

function playback(s: StreamRow, ladder: LadderState | undefined) {
  const none = { playbackUrl: null, qualities: [] as string[] };
  if (s.status !== 'LIVE') return none;
  const user = s.user.username;
  if (ladder) {
    return {
      playbackUrl: `${config.media.hlsOriginUrl}${signedLivePath(user)}/master.m3u8`,
      qualities: ladder.renditions.map((r) => r.name)
    };
  }
  // The single-quality passthrough is unsigned (MediaMTX refuses it for private streams),
  // so private streams wait for the signed multi-quality ladder.
  if (s.visibility === 'PRIVATE') return none;
  return { playbackUrl: `${config.media.hlsUrl}/live/${user}/index.m3u8`, qualities: ['source'] };
}

export const THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024;

/** Validates a planned start time: must be in the future and within a year. */
function scheduleDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const d = new Date(value);
  const now = Date.now();
  if (d.getTime() < now - 60_000)
    throw new StreamError(400, 'INVALID_SCHEDULE', 'The scheduled time must be in the future');
  if (d.getTime() > now + 366 * 86400_000)
    throw new StreamError(400, 'INVALID_SCHEDULE', 'Schedule at most one year ahead');
  return d;
}

function toDTO(s: StreamRow, ladder?: LadderState, viewerCount = 0): StreamDTO {
  const live = s.status === 'LIVE';
  return {
    id: s.id,
    title: s.title,
    description: s.description,
    tags: s.tags,
    visibility: s.visibility,
    status: s.status,
    category: s.category,
    creator: s.user,
    ...playback(s, ladder),
    thumbnailUrl: s.thumbnailKey
      ? imageUrl(s.thumbnailKey)
      : live
        ? imageUrl(liveThumbnailKey(s.user.username))
        : null,
    hasCustomThumbnail: !!s.thumbnailKey,
    language: s.language,
    scheduledFor: s.scheduledFor?.toISOString() ?? null,
    isMature: s.isMature,
    recordReplay: s.recordReplay,
    paidPromotion: s.paidPromotion,
    viewerCount: live ? viewerCount : 0,
    peakViewers: Math.max(s.peakViewers, live ? viewerCount : 0),
    reconnecting: live && s.disconnectedAt !== null,
    videoMissing: live && s.videoMissing,
    startedAt: s.startedAt?.toISOString() ?? null,
    endedAt: s.endedAt?.toISOString() ?? null,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString()
  };
}

/** Converts rows to DTOs, resolving ladder state and viewer counts for live streams via Redis. */
async function toDTOs(rows: StreamRow[]): Promise<StreamDTO[]> {
  const live = rows.filter((r) => r.status === 'LIVE');
  const [ladders, viewers] = await Promise.all([
    getLadderStates(live.map((r) => r.user.username)),
    getViewerCounts(live.map((r) => r.id))
  ]);
  return rows.map((r) => toDTO(r, ladders.get(r.user.username), viewers.get(r.id) ?? 0));
}

const toOneDTO = async (row: StreamRow): Promise<StreamDTO> => (await toDTOs([row]))[0];

export const hashStreamKey = (key: string): string =>
  crypto.createHash('sha256').update(key).digest('hex');

export class StreamsService {
  private async assertCategory(categoryId: string | null | undefined): Promise<void> {
    if (!categoryId) return;
    const found = await prisma.category.findUnique({ where: { id: categoryId } });
    if (!found) throw new StreamError(400, 'INVALID_CATEGORY', 'Category does not exist');
  }

  async create(userId: string, input: CreateStreamInput): Promise<StreamDTO> {
    await this.assertCategory(input.categoryId);
    const stream = await prisma.stream.create({
      data: {
        userId,
        title: input.title,
        description: input.description,
        categoryId: input.categoryId ?? null,
        tags: input.tags ?? [],
        visibility: input.visibility ?? 'PUBLIC',
        language: input.language ?? null,
        scheduledFor: scheduleDate(input.scheduledFor) ?? null,
        isMature: input.isMature ?? false,
        recordReplay: input.recordReplay ?? true,
        paidPromotion: input.paidPromotion ?? false
      },
      include: streamInclude
    });
    return toOneDTO(stream);
  }

  /**
   * Public discovery listing: PUBLIC streams only.
   * LIVE listings are sorted by current viewers by default (`sort=recent` to opt out);
   * `following` narrows to creators the signed-in viewer follows.
   */
  async listPublic(query: ListStreamsQuery, viewerId?: string): Promise<StreamListResponse> {
    const where: Prisma.StreamWhereInput = {
      visibility: 'PUBLIC',
      // Never list streams that were never broadcast unless explicitly asked by status
      status: query.status ?? { in: ['LIVE', 'ENDED'] },
      ...(query.category ? { category: { slug: query.category } } : {}),
      ...(query.tag ? { tags: { has: query.tag } } : {}),
      ...(query.q ? { title: { contains: query.q, mode: 'insensitive' } } : {}),
      ...(query.creator ? { user: { username: query.creator } } : {}),
      ...(query.following && viewerId
        ? { user: { followers: { some: { followerId: viewerId } } } }
        : {})
    };
    const orderBy: Prisma.StreamOrderByWithRelationInput[] = [
      { startedAt: { sort: 'desc', nulls: 'last' } },
      { createdAt: 'desc' }
    ];
    const byViewers = query.status === 'LIVE' && query.sort !== 'recent';

    if (byViewers) {
      // Viewer counts live in Redis, so rank all matching live streams in memory. The number
      // of simultaneous live streams is bounded (ADR-0002 target), so this stays small.
      const rows = await prisma.stream.findMany({
        where,
        include: streamInclude,
        orderBy,
        take: 500
      });
      const ranked = (await toDTOs(rows)).sort((a, b) => b.viewerCount - a.viewerCount);
      const start = (query.page - 1) * query.limit;
      return {
        streams: ranked.slice(start, start + query.limit),
        page: query.page,
        limit: query.limit,
        total: ranked.length
      };
    }

    const [rows, total] = await prisma.$transaction([
      prisma.stream.findMany({
        where,
        include: streamInclude,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit
      }),
      prisma.stream.count({ where })
    ]);
    return { streams: await toDTOs(rows), page: query.page, limit: query.limit, total };
  }

  /** Registers a viewer heartbeat for a LIVE stream the viewer is allowed to see. */
  async heartbeat(id: string, viewerKey: string, viewerId?: string): Promise<number | null> {
    const stream = await prisma.stream.findUnique({
      where: { id },
      select: { id: true, status: true, visibility: true, userId: true }
    });
    if (!stream || (stream.visibility === 'PRIVATE' && stream.userId !== viewerId)) {
      throw new StreamError(404, 'STREAM_NOT_FOUND', 'Stream not found');
    }
    if (stream.status !== 'LIVE') {
      throw new StreamError(409, 'NOT_LIVE', 'This stream is not live');
    }
    return recordHeartbeat(id, viewerKey);
  }

  async listMine(userId: string): Promise<StreamDTO[]> {
    const rows = await prisma.stream.findMany({
      where: { userId },
      include: streamInclude,
      orderBy: { createdAt: 'desc' }
    });
    return toDTOs(rows);
  }

  /** Returns the stream if the viewer may see it, otherwise throws 404 (no existence leak). */
  async getVisible(id: string, viewerId?: string): Promise<StreamDTO> {
    const stream = await prisma.stream.findUnique({ where: { id }, include: streamInclude });
    if (!stream || (stream.visibility === 'PRIVATE' && stream.userId !== viewerId)) {
      throw new StreamError(404, 'STREAM_NOT_FOUND', 'Stream not found');
    }
    const dto = await toOneDTO(stream);
    // The owner's Studio tabs use it to notice that another tab or device took over.
    return stream.userId === viewerId ? { ...dto, publishSession: stream.publishSession } : dto;
  }

  private async getOwned(id: string, userId: string) {
    const stream = await prisma.stream.findUnique({ where: { id } });
    if (!stream) throw new StreamError(404, 'STREAM_NOT_FOUND', 'Stream not found');
    if (stream.userId !== userId) {
      throw new StreamError(403, 'FORBIDDEN', 'You do not own this stream');
    }
    return stream;
  }

  async update(id: string, userId: string, input: UpdateStreamInput): Promise<StreamDTO> {
    await this.getOwned(id, userId);
    await this.assertCategory(input.categoryId);
    const stream = await prisma.stream.update({
      where: { id },
      data: {
        title: input.title,
        description: input.description,
        categoryId: input.categoryId,
        tags: input.tags,
        visibility: input.visibility,
        language: input.language,
        scheduledFor: scheduleDate(input.scheduledFor),
        isMature: input.isMature,
        recordReplay: input.recordReplay,
        paidPromotion: input.paidPromotion
      },
      include: streamInclude
    });
    return toOneDTO(stream);
  }

  async remove(id: string, userId: string): Promise<void> {
    const stream = await this.getOwned(id, userId);
    if (stream.status === 'LIVE') {
      throw new StreamError(409, 'STREAM_LIVE', 'End the broadcast before deleting this stream');
    }
    await prisma.stream.delete({ where: { id } });
    if (stream.thumbnailKey) await deleteObject(stream.thumbnailKey).catch(() => undefined);
  }

  /** Sets a custom thumbnail (PNG/JPEG/WebP, max 2 MB). */
  async setThumbnail(id: string, userId: string, body: Uint8Array): Promise<StreamDTO> {
    const before = await this.getOwned(id, userId);
    if (body.byteLength === 0 || body.byteLength > THUMBNAIL_MAX_BYTES) {
      throw new StreamError(400, 'INVALID_IMAGE', 'Thumbnails must be an image up to 2 MB');
    }
    const type = imageType(body);
    if (!type) throw new StreamError(400, 'INVALID_IMAGE', 'Use a PNG, JPEG or WebP image');
    const key = `thumbnails/custom-${id}-${Date.now()}.${type.ext}`;
    await putObject(key, body, type.mime);
    const stream = await prisma.stream.update({
      where: { id },
      data: { thumbnailKey: key },
      include: streamInclude
    });
    if (before.thumbnailKey) await deleteObject(before.thumbnailKey).catch(() => undefined);
    return toOneDTO(stream);
  }

  async removeThumbnail(id: string, userId: string): Promise<StreamDTO> {
    const before = await this.getOwned(id, userId);
    const stream = await prisma.stream.update({
      where: { id },
      data: { thumbnailKey: null },
      include: streamInclude
    });
    if (before.thumbnailKey) await deleteObject(before.thumbnailKey).catch(() => undefined);
    return toOneDTO(stream);
  }

  // ---- broadcasting lifecycle -------------------------------------------

  /**
   * Arms a stream for broadcasting (OFFLINE/ENDED -> STARTING). The stream becomes LIVE
   * once the media server actually receives video (see media.sync.ts). Returns what the
   * publisher needs: a short-lived WHIP token (browser) and the RTMP URL (OBS).
   * Calling it again while STARTING/LIVE simply re-issues a token (e.g. after a page reload).
   */
  async goLive(
    id: string,
    userId: string,
    input: Partial<GoLiveInput> = {}
  ): Promise<GoLiveResponse> {
    const stream = await this.getOwned(id, userId);
    const mode = input.mode ?? 'browser';

    const other = await prisma.stream.findFirst({
      where: { userId, id: { not: id }, status: { in: ['STARTING', 'LIVE'] } },
      select: { id: true, title: true }
    });
    if (other) {
      throw new StreamError(
        409,
        'ALREADY_LIVE',
        `You are already broadcasting "${other.title}". End it before starting another.`
      );
    }

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { username: true }
    });
    const path = `live/${user.username}`;
    const armed = stream.status === 'STARTING' || stream.status === 'LIVE';

    // Publish sessions: one tab/device owns a broadcast. A tab may always resume its own
    // session (reconnect, page reload); another tab must ask to take over, and a replaced tab
    // is told so instead of reconnecting and kicking the new publisher off (they would fight).
    let session: string | null = null;
    if (mode === 'browser') {
      const current = armed ? stream.publishSession : null;
      if (input.resume && current && input.resume === current) {
        session = current;
      } else if (input.resume && current && input.resume !== current) {
        throw new StreamError(
          409,
          'SESSION_REPLACED',
          'You started broadcasting from another tab or device, so this one stopped.'
        );
      } else {
        const publishing = armed && (await mediaMtx.isPublishing(path).catch(() => false));
        if (publishing && !input.takeover) {
          throw new StreamError(
            409,
            'PUBLISHING_ELSEWHERE',
            'You are already live from another tab or device.'
          );
        }
        session = crypto.randomUUID();
      }
    }

    const updated = !armed
      ? await prisma.stream.update({
          where: { id },
          data: {
            status: 'STARTING',
            startedAt: null,
            endedAt: null,
            disconnectedAt: null,
            peakViewers: 0,
            videoMissing: false,
            publishSession: session
          }
        })
      : session && session !== stream.publishSession
        ? await prisma.stream.update({ where: { id }, data: { publishSession: session } })
        : stream;

    const token = await signPublishToken(
      { userId, streamId: updated.id, ...(session ? { session } : {}) },
      { secret: config.jwt.secret, issuer: config.jwt.issuer }
    );
    const dto = await this.getVisible(updated.id, userId);
    return {
      stream: dto,
      publish: {
        path,
        token,
        whipUrl: `${config.media.webrtcUrl}/${path}/whip`,
        rtmpUrl: `${config.media.rtmpUrl}/${path}`,
        session
      }
    };
  }

  /** Ends a broadcast and disconnects the publisher. */
  /** A channel's public streams scheduled for the future, soonest first. */
  async listUpcoming(userId: string, limit = 6): Promise<StreamDTO[]> {
    const rows = await prisma.stream.findMany({
      where: {
        userId,
        visibility: 'PUBLIC',
        status: { in: ['OFFLINE', 'ENDED'] },
        scheduledFor: { gt: new Date() }
      },
      include: streamInclude,
      orderBy: { scheduledFor: 'asc' },
      take: limit
    });
    return toDTOs(rows);
  }

  /** Every live stream regardless of visibility (platform admins only). */
  async listAllLive(): Promise<StreamDTO[]> {
    const rows = await prisma.stream.findMany({
      where: { status: { in: ['STARTING', 'LIVE'] } },
      include: streamInclude,
      orderBy: { startedAt: 'desc' },
      take: 200
    });
    return toDTOs(rows);
  }

  /** Ends a broadcast as a platform admin (no ownership check). */
  async forceEnd(id: string): Promise<StreamDTO> {
    const stream = await prisma.stream.findUnique({ where: { id } });
    if (!stream) throw new StreamError(404, 'STREAM_NOT_FOUND', 'Stream not found');
    return this.end(id, stream.userId);
  }

  async end(id: string, userId: string): Promise<StreamDTO> {
    const stream = await this.getOwned(id, userId);
    if (stream.status !== 'STARTING' && stream.status !== 'LIVE') {
      throw new StreamError(409, 'NOT_LIVE', 'This stream is not broadcasting');
    }
    const wasLive = stream.status === 'LIVE';
    // Update first so the publish-auth callback rejects any immediate reconnect attempt.
    const updated = await prisma.stream.update({
      where: { id },
      data: {
        status: wasLive ? 'ENDED' : 'OFFLINE',
        endedAt: wasLive ? new Date() : null,
        disconnectedAt: null,
        publishSession: null,
        videoMissing: false
      },
      include: streamInclude
    });
    const user = updated.user.username;
    await mediaMtx.kickPublisher(`live/${user}`);
    await clearViewers(id);
    return toOneDTO(updated);
  }

  // ---- stream keys -------------------------------------------------------

  async getKeyInfo(userId: string): Promise<StreamKeyInfo> {
    const key = await prisma.streamKey.findUnique({ where: { userId } });
    return {
      exists: !!key,
      prefix: key?.keyPrefix ?? null,
      createdAt: key?.createdAt.toISOString() ?? null,
      rotatedAt: key?.rotatedAt?.toISOString() ?? null
    };
  }

  /** Creates the user's key, or replaces it (old key stops working immediately). */
  async rotateKey(userId: string): Promise<StreamKeyIssued> {
    const key = `sk_${crypto.randomBytes(24).toString('base64url')}`;
    const data = { keyHash: hashStreamKey(key), keyPrefix: key.slice(0, 8) };
    const existing = await prisma.streamKey.findUnique({ where: { userId } });
    const saved = existing
      ? await prisma.streamKey.update({
          where: { userId },
          data: { ...data, rotatedAt: new Date(), lastUsedAt: null }
        })
      : await prisma.streamKey.create({ data: { userId, ...data } });
    return {
      exists: true,
      key,
      prefix: saved.keyPrefix,
      createdAt: saved.createdAt.toISOString(),
      rotatedAt: saved.rotatedAt?.toISOString() ?? null
    };
  }

  async listCategories() {
    return prisma.category.findMany({
      select: { id: true, slug: true, name: true },
      orderBy: { name: 'asc' }
    });
  }
}

export const streamsService = new StreamsService();
