import crypto from 'node:crypto';
import { prisma, Prisma } from '@streamline/database';
import { hashPassword, verifyPassword } from '@streamline/auth';
import {
  mergePreferences,
  type BlockedUserDTO,
  type SafeUser,
  type SessionDTO,
  type UserPreferences
} from '@streamline/types';
import type { PreferencesInput, UpdateProfileInput } from '@streamline/validation';
import { config } from '../../config/env.js';
import { actionEmail, sendMail } from '../../lib/mailer.js';
import { deleteObject, deletePrefix, putObject } from '../../lib/storage.js';
import { imageUrl, toLinks, toSafeUser } from '../../lib/user.js';
import { describeUserAgent, maskIp } from '../../lib/userAgent.js';
import { StreamError } from '../streams/streams.service.js';
import { imageType } from '../../lib/image.js';

const HOUR = 3600 * 1000;
export const USERNAME_COOLDOWN_MS = 30 * 24 * HOUR;
const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

type TokenType = 'EMAIL_VERIFY' | 'PASSWORD_RESET' | 'EMAIL_CHANGE';

async function issueToken(userId: string, type: TokenType, ttlMs: number, payload?: string) {
  // One live token per purpose: older unused tokens stop working.
  await prisma.authToken.deleteMany({ where: { userId, type, usedAt: null } });
  const token = crypto.randomBytes(32).toString('base64url');
  await prisma.authToken.create({
    data: {
      userId,
      type,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + ttlMs),
      payload: payload ?? null
    }
  });
  return token;
}

/** Validates and consumes a token in one step (single use). */
async function consumeToken(token: string, type: TokenType) {
  const row = await prisma.authToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.type !== type || row.usedAt || row.expiresAt < new Date()) {
    throw new StreamError(400, 'INVALID_TOKEN', 'This link is invalid or has expired');
  }
  const used = await prisma.authToken.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: new Date() }
  });
  if (used.count === 0)
    throw new StreamError(400, 'INVALID_TOKEN', 'This link has already been used');
  return { userId: row.userId, payload: row.payload };
}

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const BANNER_MAX_BYTES = 6 * 1024 * 1024;

export class AccountService {
  async sendVerification(userId: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.emailVerifiedAt) return;
    const token = await issueToken(userId, 'EMAIL_VERIFY', 48 * HOUR);
    const url = `${config.frontendUrl}/verify-email?token=${token}`;
    await sendMail({
      to: user.email,
      subject: 'Confirm your StreamLine email',
      ...actionEmail({
        heading: `Welcome, ${user.username}!`,
        body: 'Confirm your email address to secure your account and get notified about your channel.',
        action: 'Confirm email',
        url,
        footer:
          'This link expires in 48 hours. If you did not create an account, ignore this email.'
      })
    });
  }

  async verifyEmail(token: string): Promise<void> {
    const { userId } = await consumeToken(token, 'EMAIL_VERIFY');
    await prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
  }

  /** Always succeeds from the caller's view, so it cannot be used to discover accounts. */
  async forgotPassword(email: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.suspendedAt) return;
    const token = await issueToken(user.id, 'PASSWORD_RESET', HOUR);
    await sendMail({
      to: user.email,
      subject: 'Reset your StreamLine password',
      ...actionEmail({
        heading: 'Reset your password',
        body: `Someone (hopefully you) asked to reset the password for ${user.username}. Choose a new one with the button below.`,
        action: 'Choose a new password',
        url: `${config.frontendUrl}/reset-password?token=${token}`,
        footer:
          'This link expires in 1 hour and works once. If you did not ask for this, you can ignore this email.'
      })
    });
  }

  /** Sets a new password and signs the account out everywhere. */
  async resetPassword(token: string, password: string): Promise<void> {
    const { userId } = await consumeToken(token, 'PASSWORD_RESET');
    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        // Proving access to the inbox also verifies the email.
        data: { passwordHash: await hashPassword(password), emailVerifiedAt: new Date() }
      }),
      prisma.refreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() }
      })
    ]);
  }

  /** Changes the password and revokes every session (the caller gets a fresh one). */
  async changePassword(userId: string, current: string, next: string) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(user.passwordHash, current))) {
      throw new StreamError(400, 'WRONG_PASSWORD', 'Your current password is incorrect');
    }
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(next) }
    });
    await this.revokeAllSessions(userId);
    return updated;
  }

  async revokeAllSessions(userId: string): Promise<number> {
    const res = await prisma.refreshSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    return res.count;
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<SafeUser> {
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(input.displayName !== undefined ? { displayName: input.displayName || null } : {}),
        ...(input.bio !== undefined ? { bio: input.bio || null } : {}),
        ...(input.links !== undefined ? { links: input.links } : {})
      }
    });
    return toSafeUser(user);
  }

  /* ---------------- sessions ---------------- */

  /** Signed-in devices: one entry per refresh-token family that is still active. */
  async listSessions(userId: string, currentId?: string): Promise<SessionDTO[]> {
    const rows = await prisma.refreshSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' }
    });
    const firstSeen = new Map<string, Date>(
      (
        await prisma.refreshSession.groupBy({
          by: ['familyId'],
          where: { userId, familyId: { in: rows.map((r) => r.familyId) } },
          _min: { createdAt: true }
        })
      ).map((g) => [g.familyId, g._min.createdAt ?? new Date()])
    );
    const seen = new Set<string>();
    return rows
      .filter((r) => (seen.has(r.familyId) ? false : (seen.add(r.familyId), true)))
      .map((r) => ({
        id: r.familyId,
        ...describeUserAgent(r.userAgent),
        ip: maskIp(r.ip),
        createdAt: (firstSeen.get(r.familyId) ?? r.createdAt).toISOString(),
        lastActiveAt: (r.lastUsedAt ?? r.createdAt).toISOString(),
        current: r.familyId === currentId
      }))
      .sort(
        (a, b) =>
          Number(b.current) - Number(a.current) || b.lastActiveAt.localeCompare(a.lastActiveAt)
      );
  }

  /** Signs one device out (its whole refresh-token family). */
  async revokeSession(userId: string, familyId: string): Promise<void> {
    const res = await prisma.refreshSession.updateMany({
      where: { userId, familyId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    if (res.count === 0) throw new StreamError(404, 'NOT_FOUND', 'Session not found');
  }

  /** Signs out every device except the current one. */
  async revokeOtherSessions(userId: string, currentId?: string): Promise<number> {
    const res = await prisma.refreshSession.updateMany({
      where: { userId, revokedAt: null, ...(currentId ? { familyId: { not: currentId } } : {}) },
      data: { revokedAt: new Date() }
    });
    return res.count;
  }

  /* ---------------- username & email ---------------- */

  /** New username, at most once every 30 days and never while live. */
  async changeUsername(userId: string, username: string): Promise<SafeUser> {
    const next = username.toLowerCase();
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.username === next) return toSafeUser(user);
    if (
      user.usernameChangedAt &&
      Date.now() - user.usernameChangedAt.getTime() < USERNAME_COOLDOWN_MS
    ) {
      const when = new Date(user.usernameChangedAt.getTime() + USERNAME_COOLDOWN_MS);
      throw new StreamError(
        429,
        'USERNAME_COOLDOWN',
        `You can change your username again on ${when.toDateString()}`
      );
    }
    const live = await prisma.stream.count({
      where: { userId, status: { in: ['LIVE', 'STARTING'] } }
    });
    if (live)
      throw new StreamError(409, 'LIVE_NOW', 'End your live stream before changing your username');
    const taken = await prisma.user.findUnique({ where: { username: next }, select: { id: true } });
    if (taken) throw new StreamError(409, 'USERNAME_TAKEN', 'This username is already taken');
    try {
      const updated = await prisma.user.update({
        where: { id: userId },
        data: { username: next, usernameChangedAt: new Date() }
      });
      return toSafeUser(updated);
    } catch {
      throw new StreamError(409, 'USERNAME_TAKEN', 'This username is already taken');
    }
  }

  /** Sends a confirmation link to the new address; nothing changes until it is clicked. */
  async requestEmailChange(userId: string, email: string, password: string): Promise<void> {
    const next = email.toLowerCase();
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(user.passwordHash, password))) {
      throw new StreamError(400, 'WRONG_PASSWORD', 'Your password is incorrect');
    }
    if (user.email === next) throw new StreamError(400, 'SAME_EMAIL', 'That is already your email');
    const taken = await prisma.user.findUnique({ where: { email: next }, select: { id: true } });
    if (taken)
      throw new StreamError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    const token = await issueToken(userId, 'EMAIL_CHANGE', 24 * HOUR, next);
    await sendMail({
      to: next,
      subject: 'Confirm your new StreamLine email',
      ...actionEmail({
        heading: 'Confirm your new email address',
        body: `You asked to change the email for @${user.username} to this address. Confirm to finish.`,
        action: 'Confirm new email',
        url: `${config.frontendUrl}/verify-email?change=${token}`,
        footer: 'This link expires in 24 hours. If you did not ask for this, ignore this email.'
      })
    });
    await sendMail({
      to: user.email,
      subject: 'Your StreamLine email is being changed',
      ...actionEmail({
        heading: 'Email change requested',
        body: `Someone signed in as @${user.username} asked to change the account email to ${next}. If this wasn't you, change your password now.`,
        action: 'Open security settings',
        url: `${config.frontendUrl}/settings/security`,
        footer: 'Your email stays the same until the new address is confirmed.'
      })
    }).catch(() => undefined);
  }

  async confirmEmailChange(token: string): Promise<void> {
    const { userId, payload } = await consumeToken(token, 'EMAIL_CHANGE');
    if (!payload)
      throw new StreamError(400, 'INVALID_TOKEN', 'This link is invalid or has expired');
    const taken = await prisma.user.findUnique({ where: { email: payload }, select: { id: true } });
    if (taken && taken.id !== userId) {
      throw new StreamError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    }
    await prisma.user.update({
      where: { id: userId },
      data: { email: payload, emailVerifiedAt: new Date() }
    });
  }

  /* ---------------- preferences ---------------- */

  async getPreferences(userId: string): Promise<UserPreferences> {
    const u = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { preferences: true }
    });
    return mergePreferences(u.preferences);
  }

  async updatePreferences(userId: string, patch: PreferencesInput): Promise<UserPreferences> {
    const cur = await this.getPreferences(userId);
    const n = patch.notifications ?? {};
    const next: UserPreferences = {
      notifications: {
        live: { ...cur.notifications.live, ...(n.live ?? {}) },
        newFollower: { ...cur.notifications.newFollower, ...(n.newFollower ?? {}) },
        recordingReady: { ...cur.notifications.recordingReady, ...(n.recordingReady ?? {}) },
        productEmail: n.productEmail ?? cur.notifications.productEmail
      },
      playback: { ...cur.playback, ...(patch.playback ?? {}) },
      privacy: { ...cur.privacy, ...(patch.privacy ?? {}) }
    };
    await prisma.user.update({
      where: { id: userId },
      data: { preferences: next as unknown as Prisma.InputJsonValue }
    });
    return next;
  }

  /* ---------------- blocks ---------------- */

  async listBlocks(userId: string): Promise<BlockedUserDTO[]> {
    const rows = await prisma.userBlock.findMany({
      where: { blockerId: userId },
      orderBy: { createdAt: 'desc' },
      include: { blocked: { select: { username: true, displayName: true, avatarKey: true } } }
    });
    return rows.map((r) => ({
      username: r.blocked.username,
      displayName: r.blocked.displayName,
      avatarUrl: imageUrl(r.blocked.avatarKey),
      blockedAt: r.createdAt.toISOString()
    }));
  }

  /** Block: they stop following you and can't follow again; you no longer see their chat. */
  async block(userId: string, username: string): Promise<BlockedUserDTO[]> {
    const target = await prisma.user.findUnique({ where: { username: username.toLowerCase() } });
    if (!target) throw new StreamError(404, 'USER_NOT_FOUND', 'User not found');
    if (target.id === userId)
      throw new StreamError(400, 'CANNOT_BLOCK_SELF', 'You cannot block yourself');
    await prisma.userBlock.upsert({
      where: { blockerId_blockedId: { blockerId: userId, blockedId: target.id } },
      create: { blockerId: userId, blockedId: target.id },
      update: {}
    });
    await prisma.follow.deleteMany({ where: { followerId: target.id, followingId: userId } });
    return this.listBlocks(userId);
  }

  async unblock(userId: string, username: string): Promise<BlockedUserDTO[]> {
    const target = await prisma.user.findUnique({ where: { username: username.toLowerCase() } });
    if (target) {
      await prisma.userBlock.deleteMany({ where: { blockerId: userId, blockedId: target.id } });
    }
    return this.listBlocks(userId);
  }

  /* ---------------- data export & deletion ---------------- */

  /** Everything StreamLine stores about the user, as JSON (right of access / portability). */
  async exportData(userId: string): Promise<Record<string, unknown>> {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const [
      streams,
      recordings,
      follows,
      followers,
      messages,
      history,
      likes,
      notifications,
      reportsFiled,
      blocks,
      sessions,
      appeals
    ] = await Promise.all([
      prisma.stream.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
      prisma.recording.findMany({ where: { userId }, orderBy: { startedAt: 'desc' } }),
      prisma.follow.findMany({
        where: { followerId: userId },
        include: { following: { select: { username: true } } }
      }),
      prisma.follow.count({ where: { followingId: userId } }),
      prisma.chatMessage.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 10_000,
        select: { body: true, createdAt: true, deletedAt: true, streamId: true }
      }),
      prisma.watchHistory.findMany({ where: { userId }, orderBy: { lastWatchedAt: 'desc' } }),
      prisma.recordingLike.findMany({ where: { userId } }),
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 1000
      }),
      prisma.report.findMany({
        where: { reporterId: userId },
        select: { targetType: true, reason: true, details: true, status: true, createdAt: true }
      }),
      prisma.userBlock.findMany({
        where: { blockerId: userId },
        include: { blocked: { select: { username: true } } }
      }),
      this.listSessions(userId),
      prisma.accountAppeal.findMany({ where: { userId } })
    ]);
    return {
      exportedAt: new Date().toISOString(),
      account: {
        id: user.id,
        username: user.username,
        email: user.email,
        emailVerified: !!user.emailVerifiedAt,
        displayName: user.displayName,
        bio: user.bio,
        links: toLinks(user.links),
        role: user.role,
        createdAt: user.createdAt,
        termsAcceptedAt: user.termsAcceptedAt,
        suspendedAt: user.suspendedAt,
        suspensionReason: user.suspensionReason
      },
      preferences: mergePreferences(user.preferences),
      streams: streams.map((s) => ({
        id: s.id,
        title: s.title,
        description: s.description,
        tags: s.tags,
        visibility: s.visibility,
        status: s.status,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        createdAt: s.createdAt
      })),
      recordings: recordings.map((r) => ({
        id: r.id,
        streamId: r.streamId,
        status: r.status,
        published: r.published,
        durationSeconds: r.durationSeconds,
        viewCount: r.viewCount,
        startedAt: r.startedAt
      })),
      following: follows.map((f) => ({
        channel: f.following.username,
        since: f.createdAt,
        notify: f.notify
      })),
      followerCount: followers,
      chatMessages: messages,
      watchHistory: history,
      likes,
      notifications,
      reportsFiled,
      blockedUsers: blocks.map((b) => ({ username: b.blocked.username, since: b.createdAt })),
      sessions,
      appeals
    };
  }

  /** Deletes the account (password required) and its stored files. */
  async deleteAccount(userId: string, password: string): Promise<void> {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(user.passwordHash, password))) {
      throw new StreamError(400, 'WRONG_PASSWORD', 'Your password is incorrect');
    }
    const [recordings, streams] = await Promise.all([
      prisma.recording.findMany({ where: { userId }, select: { id: true } }),
      prisma.stream.findMany({
        where: { userId, thumbnailKey: { not: null } },
        select: { thumbnailKey: true }
      })
    ]);
    // Cascades to streams, chat, follows, recordings, history, notes and so on.
    await prisma.user.delete({ where: { id: userId } });
    // Best effort: files in object storage.
    const keys = [user.avatarKey, user.bannerKey, ...streams.map((s) => s.thumbnailKey)].filter(
      (k): k is string => !!k
    );
    await Promise.all(keys.map((k) => deleteObject(k).catch(() => undefined)));
    for (const r of recordings) {
      await deletePrefix(`recordings/${r.id}/`).catch(() => undefined);
      await deleteObject(`thumbnails/rec-${r.id}.jpg`).catch(() => undefined);
    }
  }

  async setAvatar(userId: string, body: Uint8Array): Promise<SafeUser> {
    if (body.byteLength === 0 || body.byteLength > AVATAR_MAX_BYTES) {
      throw new StreamError(400, 'INVALID_IMAGE', 'Avatars must be an image up to 2 MB');
    }
    const type = imageType(body);
    if (!type) throw new StreamError(400, 'INVALID_IMAGE', 'Use a PNG, JPEG or WebP image');
    const key = `avatars/${userId}-${Date.now()}.${type.ext}`;
    await putObject(key, body, type.mime);
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const user = await prisma.user.update({ where: { id: userId }, data: { avatarKey: key } });
    if (before.avatarKey) await deleteObject(before.avatarKey).catch(() => undefined);
    return toSafeUser(user);
  }

  /** Channel banner (wide image shown at the top of the channel page). */
  async setBanner(userId: string, body: Uint8Array): Promise<SafeUser> {
    if (body.byteLength === 0 || body.byteLength > BANNER_MAX_BYTES) {
      throw new StreamError(400, 'INVALID_IMAGE', 'Banners must be an image up to 6 MB');
    }
    const type = imageType(body);
    if (!type) throw new StreamError(400, 'INVALID_IMAGE', 'Use a PNG, JPEG or WebP image');
    const key = `banners/${userId}-${Date.now()}.${type.ext}`;
    await putObject(key, body, type.mime);
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const user = await prisma.user.update({ where: { id: userId }, data: { bannerKey: key } });
    if (before.bannerKey) await deleteObject(before.bannerKey).catch(() => undefined);
    return toSafeUser(user);
  }

  async removeBanner(userId: string): Promise<SafeUser> {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const user = await prisma.user.update({ where: { id: userId }, data: { bannerKey: null } });
    if (before.bannerKey) await deleteObject(before.bannerKey).catch(() => undefined);
    return toSafeUser(user);
  }

  async removeAvatar(userId: string): Promise<SafeUser> {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const user = await prisma.user.update({ where: { id: userId }, data: { avatarKey: null } });
    if (before.avatarKey) await deleteObject(before.avatarKey).catch(() => undefined);
    return toSafeUser(user);
  }
}

export const accountService = new AccountService();
