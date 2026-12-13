import crypto from 'node:crypto';
import { prisma } from '@streamline/database';
import { hashPassword, verifyPassword } from '@streamline/auth';
import type { SafeUser } from '@streamline/types';
import type { UpdateProfileInput } from '@streamline/validation';
import { config } from '../../config/env.js';
import { actionEmail, sendMail } from '../../lib/mailer.js';
import { deleteObject, putObject } from '../../lib/storage.js';
import { toSafeUser } from '../../lib/user.js';
import { StreamError } from '../streams/streams.service.js';

const HOUR = 3600 * 1000;
const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

async function issueToken(userId: string, type: 'EMAIL_VERIFY' | 'PASSWORD_RESET', ttlMs: number) {
  // One live token per purpose: older unused tokens stop working.
  await prisma.authToken.deleteMany({ where: { userId, type, usedAt: null } });
  const token = crypto.randomBytes(32).toString('base64url');
  await prisma.authToken.create({
    data: { userId, type, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ttlMs) }
  });
  return token;
}

/** Validates and consumes a token in one step (single use). */
async function consumeToken(token: string, type: 'EMAIL_VERIFY' | 'PASSWORD_RESET') {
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
  return row.userId;
}

/** Image formats accepted for avatars, detected from the file's magic bytes. */
function imageType(buf: Uint8Array): { ext: string; mime: string } | null {
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)
    return { ext: 'png', mime: 'image/png' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return { ext: 'jpg', mime: 'image/jpeg' };
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  )
    return { ext: 'webp', mime: 'image/webp' };
  return null;
}
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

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
    const userId = await consumeToken(token, 'EMAIL_VERIFY');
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
    const userId = await consumeToken(token, 'PASSWORD_RESET');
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
        ...(input.bio !== undefined ? { bio: input.bio || null } : {})
      }
    });
    return toSafeUser(user);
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

  async removeAvatar(userId: string): Promise<SafeUser> {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const user = await prisma.user.update({ where: { id: userId }, data: { avatarKey: null } });
    if (before.avatarKey) await deleteObject(before.avatarKey).catch(() => undefined);
    return toSafeUser(user);
  }
}

export const accountService = new AccountService();
