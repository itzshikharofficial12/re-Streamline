'use client';

import Link from 'next/link';
import { LogOut } from 'lucide-react';
import { useSession } from '@/lib/session';
import { Avatar } from '@/components/app/ui';
import { Tip } from '@/components/app/primitives';

/** Bottom-of-sidebar profile card: avatar + name (→ your channel) and a sign-out button. */
export function ProfileCard() {
  const { user, logout } = useSession();
  if (!user) return null;
  return (
    <div className="sl-profile-card">
      <Link href={`/channel/${user.username}`} className="sl-profile-main" title="Your channel">
        <Avatar name={user.username} size={38} src={user.avatarUrl} />
        <span>
          <b>{user.displayName || user.username}</b>
          <small>@{user.username}</small>
        </span>
      </Link>
      <Tip label="Sign out">
        <button
          type="button"
          className="sl-icon-btn sl-signout"
          onClick={() => void logout()}
          aria-label="Sign out"
        >
          <LogOut size={18} />
        </button>
      </Tip>
    </div>
  );
}
