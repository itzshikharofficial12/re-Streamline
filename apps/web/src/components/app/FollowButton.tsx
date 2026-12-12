'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { Icon } from './Icon';

/**
 * Follow / Following toggle. Signed-out users get a link to log in; the button is hidden
 * on your own channel.
 */
export function FollowButton({
  username,
  initialFollowing,
  onChange,
  size = 'md'
}: {
  username: string;
  initialFollowing: boolean;
  onChange?: (following: boolean, followerCount: number) => void;
  size?: 'md' | 'lg';
}) {
  const { user, loading } = useSession();
  const [following, setFollowing] = useState(initialFollowing);
  const [busy, setBusy] = useState(false);
  const cls = `sl-btn ${size === 'lg' ? 'sl-btn-lg' : ''}`;

  if (loading) return null;
  if (!user) {
    return (
      <Link href="/login" className={`${cls} sl-btn-primary`}>
        <Icon name="heart" />
        Follow
      </Link>
    );
  }
  if (user.username === username) return null;

  const toggle = async () => {
    setBusy(true);
    try {
      const res = following ? await api.users.unfollow(username) : await api.users.follow(username);
      setFollowing(res.following);
      onChange?.(res.following, res.followerCount);
    } catch {
      // leave the state unchanged on failure
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className={`${cls} ${following ? '' : 'sl-btn-primary'}`}
      onClick={toggle}
      disabled={busy}
      aria-pressed={following}
    >
      <Icon name="heart" />
      {following ? 'Following' : 'Follow'}
    </button>
  );
}
