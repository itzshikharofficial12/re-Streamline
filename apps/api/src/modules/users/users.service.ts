import { prisma } from '@streamline/database';
import {
  mergePreferences,
  type ChannelProfile,
  type FollowingEntry,
  type FollowResult,
  type RecordingDTO
} from '@streamline/types';
import { recordingInclude, toRecordingDTO } from '../recordings/recordings.service.js';
import { streamsService, StreamError } from '../streams/streams.service.js';
import { imageUrl, toLinks } from '../../lib/user.js';
import { onNewFollower } from '../notifications/notifications.service.js';

const normalise = (username: string) => username.trim().toLowerCase();

export class UsersService {
  private async findByUsername(username: string) {
    const user = await prisma.user.findUnique({
      where: { username: normalise(username) },
      select: {
        id: true,
        username: true,
        createdAt: true,
        displayName: true,
        bio: true,
        avatarKey: true,
        bannerKey: true,
        links: true,
        role: true,
        preferences: true
      }
    });
    if (!user) throw new StreamError(404, 'USER_NOT_FOUND', 'Channel not found');
    return user;
  }

  /** Public channel page data. */
  async getChannel(username: string, viewerId?: string): Promise<ChannelProfile> {
    const user = await this.findByUsername(username);
    const publicReplay = {
      userId: user.id,
      status: 'READY' as const,
      published: true,
      stream: { visibility: 'PUBLIC' as const }
    };
    const [replays, views, likes, streamed, cats] = await Promise.all([
      prisma.recording.count({ where: publicReplay }),
      prisma.recording.aggregate({ where: publicReplay, _sum: { viewCount: true } }),
      prisma.recordingLike.count({ where: { recording: publicReplay } }),
      prisma.recording.aggregate({ where: publicReplay, _sum: { durationSeconds: true } }),
      prisma.stream.groupBy({
        by: ['categoryId'],
        where: {
          userId: user.id,
          categoryId: { not: null },
          startedAt: { not: null },
          visibility: 'PUBLIC'
        },
        _count: { _all: true },
        orderBy: { _count: { categoryId: 'desc' } },
        take: 5
      })
    ]);
    const catRows = await prisma.category.findMany({
      where: { id: { in: cats.map((c) => c.categoryId!).filter(Boolean) } },
      select: { id: true, slug: true, name: true }
    });
    const catById = new Map(catRows.map((c) => [c.id, c]));
    const [followerCount, followingCount, follow, live] = await Promise.all([
      prisma.follow.count({ where: { followingId: user.id } }),
      prisma.follow.count({ where: { followerId: user.id } }),
      viewerId
        ? prisma.follow.findUnique({
            where: { followerId_followingId: { followerId: viewerId, followingId: user.id } }
          })
        : Promise.resolve(null),
      prisma.stream.findFirst({
        where: {
          userId: user.id,
          status: 'LIVE',
          // the channel owner also sees their own unlisted/private live stream
          ...(viewerId === user.id ? {} : { visibility: 'PUBLIC' })
        },
        select: { id: true }
      })
    ]);
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      bio: user.bio,
      avatarUrl: imageUrl(user.avatarKey),
      createdAt: user.createdAt.toISOString(),
      followerCount,
      followingCount,
      isFollowing: !!follow,
      notifyLive: follow ? follow.notify : null,
      isSelf: viewerId === user.id,
      liveStream: live ? await streamsService.getVisible(live.id, viewerId) : null,
      upcoming: await streamsService.listUpcoming(user.id),
      links: toLinks(user.links),
      bannerUrl: imageUrl(user.bannerKey),
      stats: {
        replays,
        totalViews: views._sum.viewCount ?? 0,
        totalLikes: likes,
        streamedSeconds: streamed._sum.durationSeconds ?? 0
      },
      topCategories: cats
        .map((c) => {
          const cat = catById.get(c.categoryId!);
          return cat ? { slug: cat.slug, name: cat.name, count: c._count._all } : null;
        })
        .filter((c): c is { slug: string; name: string; count: number } => !!c),
      likesVisible: viewerId === user.id || mergePreferences(user.preferences).privacy.showLikes,
      isStaff: user.role !== 'USER'
    };
  }

  /** Replays the channel owner liked (only if they made it public, or it's their own page). */
  async likes(username: string, viewerId?: string, limit = 24): Promise<RecordingDTO[]> {
    const user = await this.findByUsername(username);
    if (viewerId !== user.id && !mergePreferences(user.preferences).privacy.showLikes) {
      throw new StreamError(403, 'LIKES_PRIVATE', 'This channel keeps its liked replays private');
    }
    const rows = await prisma.recordingLike.findMany({
      where: {
        userId: user.id,
        recording: { status: 'READY', published: true, stream: { visibility: { not: 'PRIVATE' } } }
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 60),
      include: { recording: { include: recordingInclude } }
    });
    return rows.map((r) => toRecordingDTO(r.recording));
  }

  /** Idempotent: following twice is not an error. */
  async follow(viewerId: string, username: string): Promise<FollowResult> {
    const target = await this.findByUsername(username);
    if (target.id === viewerId) {
      throw new StreamError(400, 'CANNOT_FOLLOW_SELF', 'You cannot follow yourself');
    }
    const blocked = await prisma.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId: target.id, blockedId: viewerId } }
    });
    if (blocked) throw new StreamError(403, 'BLOCKED', "You can't follow this channel");
    const key = { followerId_followingId: { followerId: viewerId, followingId: target.id } };
    const existing = await prisma.follow.findUnique({ where: key });
    if (!existing) {
      await prisma.follow
        .create({ data: { followerId: viewerId, followingId: target.id } })
        .then(() => onNewFollower(viewerId, target.id))
        .catch(() => undefined); // concurrent duplicate follow: already following
    }
    return {
      following: true,
      followerCount: await prisma.follow.count({ where: { followingId: target.id } })
    };
  }

  /** Idempotent: unfollowing someone you do not follow is not an error. */
  async unfollow(viewerId: string, username: string): Promise<FollowResult> {
    const target = await this.findByUsername(username);
    await prisma.follow.deleteMany({ where: { followerId: viewerId, followingId: target.id } });
    return {
      following: false,
      followerCount: await prisma.follow.count({ where: { followingId: target.id } })
    };
  }

  /** Turns go-live notifications for one followed channel on or off (the bell). */
  async setNotify(
    viewerId: string,
    username: string,
    notify: boolean
  ): Promise<{ notify: boolean }> {
    const target = await this.findByUsername(username);
    const res = await prisma.follow.updateMany({
      where: { followerId: viewerId, followingId: target.id },
      data: { notify }
    });
    if (res.count === 0)
      throw new StreamError(404, 'NOT_FOLLOWING', 'You do not follow this channel');
    return { notify };
  }

  /** Creators the viewer follows, live ones first. */
  async listFollowing(viewerId: string): Promise<FollowingEntry[]> {
    const rows = await prisma.follow.findMany({
      where: { followerId: viewerId },
      orderBy: { createdAt: 'desc' },
      select: {
        createdAt: true,
        notify: true,
        following: {
          select: {
            username: true,
            streams: {
              where: { status: 'LIVE', visibility: 'PUBLIC' },
              select: { id: true, title: true },
              take: 1
            }
          }
        }
      }
    });
    return rows
      .map((r) => ({
        username: r.following.username,
        followedAt: r.createdAt.toISOString(),
        notify: r.notify,
        liveStream: r.following.streams[0] ?? null
      }))
      .sort((a, b) => Number(!!b.liveStream) - Number(!!a.liveStream));
  }
}

export const usersService = new UsersService();
