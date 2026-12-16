import type { ProfileLink, SafeUser, UserRole } from '@streamline/types';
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
  links?: unknown;
  usernameChangedAt?: Date | null;
  bannerKey?: string | null;
}

/** Stored JSON -> clean list of links. */
export function toLinks(v: unknown): ProfileLink[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (l): l is ProfileLink =>
        !!l && typeof l === 'object' && typeof l.label === 'string' && typeof l.url === 'string'
    )
    .slice(0, 5)
    .map((l) => ({ label: l.label, url: l.url }));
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
    updatedAt: u.updatedAt.toISOString(),
    links: toLinks(u.links),
    bannerUrl: imageUrl(u.bannerKey ?? null),
    usernameChangedAt: u.usernameChangedAt?.toISOString() ?? null
  };
}
