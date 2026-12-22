import { parse } from 'cookie';
import { verifyAccessToken } from '@streamline/auth';
import { prisma } from '@streamline/database';
import { config } from './config.js';

export interface SocketUser {
  id: string;
  username: string;
  isAdmin: boolean;
}

/** Same rule as the API (apps/api/src/lib/platform.ts): temporary suspensions expire. */
export function isSuspended(u: { suspendedAt: Date | null; suspendedUntil: Date | null }) {
  return !!u.suspendedAt && (!u.suspendedUntil || u.suspendedUntil > new Date());
}

/**
 * Resolves the user from the HttpOnly `access_token` cookie (or a Bearer token) sent with
 * the Socket.IO handshake. Returns null for anonymous viewers or invalid/expired tokens.
 */
export async function authenticate(headers: {
  cookie?: string;
  authorization?: string;
}): Promise<SocketUser | null> {
  let token = headers.cookie ? parse(headers.cookie).access_token : undefined;
  if (!token && headers.authorization?.startsWith('Bearer '))
    token = headers.authorization.slice(7);
  if (!token) return null;
  try {
    const payload = await verifyAccessToken(token, config.jwt);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, username: true, role: true, suspendedAt: true, suspendedUntil: true }
    });
    // A suspended account is treated as a signed-out guest: it can read chat but not post.
    if (!user || isSuspended(user)) return null;
    return { id: user.id, username: user.username, isAdmin: user.role !== 'USER' };
  } catch {
    return null;
  }
}
