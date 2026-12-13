import type { SafeUser, UserRole } from '@streamline/types';
import { config } from '../config/env.js';

export interface UserRow {
  id: string;
  email: string;
  username: string;
  displayName: string | null;
  bio: string | null;
  avatarKey: string | null;
  emailVerifiedAt: Date | null;
  role: UserRole;
  createdAt: Date;
  updatedAt: Date;
}

/** Public URL for an object served through the media origin's /img/ path. */
export const imageUrl = (key: string | null) =>
  key ? `${config.media.hlsOriginUrl}/img/${key}` : null;

/** The only shape in which a user leaves the API (never includes the password hash). */
export function toSafeUser(u: UserRow): SafeUser {
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    displayName: u.displayName,
    bio: u.bio,
    avatarUrl: imageUrl(u.avatarKey),
    emailVerified: u.emailVerifiedAt !== null,
    role: u.role,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString()
  };
}
