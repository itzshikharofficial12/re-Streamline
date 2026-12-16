'use client';

import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { ChannelProfile, RecordingDTO } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import {
  Avatar,
  EmptyState,
  RecordingCard,
  StreamCard,
  formatViewers,
  thumbStyle
} from '@/components/app/ui';
import { FollowButton } from '@/components/app/FollowButton';
import { scheduleLabel } from '@/components/app/StreamNotices';
import { ReportDialog } from '@/components/app/ReportDialog';
import { useSession } from '@/lib/session';
import { Icon } from '@/components/app/Icon';
import { CardGridSkeleton, Skeleton } from '@/components/app/primitives';

export default function ChannelPage() {
  const { username } = useParams<{ username: string }>();
  const [channel, setChannel] = useState<ChannelProfile | null>(null);
  const [past, setPast] = useState<RecordingDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const { user } = useSession();

  useEffect(() => {
    const load = () => {
      api.users
        .channel(username)
        .then((c) => {
          setChannel(c);
          setError(null);
        })
        .catch((err) =>
          setError(
            err instanceof ApiError && err.status === 404
              ? 'Channel not found.'
              : 'Could not load this channel.'
          )
        );
      api.recordings
        .list({ creator: username.toLowerCase(), limit: 24 })
        .then((r) => setPast(r.recordings))
        .catch(() => undefined);
    };
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [username]);

  if (error) {
    return (
      <div className="sl-card">
        <EmptyState title={error}>
          <Link href="/discover" className="sl-btn" style={{ marginTop: 12 }}>
            Back to Discover
          </Link>
        </EmptyState>
      </div>
    );
  }
  if (!channel)
    return (
      <div role="status" aria-label="Loading channel">
        <Skeleton height={220} radius={16} style={{ marginBottom: 24 }} />
        <CardGridSkeleton count={4} />
      </div>
    );

  const live = channel.liveStream;

  return (
    <>
      <div className="sl-card" style={{ overflow: 'hidden' }}>
        <div style={{ ...thumbStyle(channel.username), height: 120 }} />
        <div
          className="sl-card-body sl-row sl-between"
          style={{ marginTop: -36, alignItems: 'flex-end', gap: 16 }}
        >
          <div className="sl-row" style={{ gap: 16, alignItems: 'flex-end' }}>
            <span
              style={{
                borderRadius: '50%',
                border: '4px solid var(--card)',
                display: 'inline-flex'
              }}
            >
              <Avatar name={channel.username} size={84} src={channel.avatarUrl} />
            </span>
            <div style={{ paddingBottom: 6 }}>
              <h2 style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em' }}>
                {channel.displayName || channel.username}
              </h2>
              <div className="sl-muted" style={{ marginTop: 4 }}>
                @{channel.username} · {formatViewers(channel.followerCount)} follower
                {channel.followerCount === 1 ? '' : 's'} · {formatViewers(channel.followingCount)}{' '}
                following · joined {new Date(channel.createdAt).toLocaleDateString()}
              </div>
              {channel.bio && <p className="sl-channel-bio">{channel.bio}</p>}
              {channel.links.length > 0 && (
                <div className="sl-channel-links">
                  {channel.links.map((l) => (
                    <a
                      key={l.url}
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow ugc"
                    >
                      <ExternalLink size={13} /> {l.label}
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="sl-row" style={{ paddingBottom: 6 }}>
            {channel.isSelf ? (
              <Link href="/studio/streams" className="sl-btn sl-btn-primary">
                <Icon name="cam" />
                Go live
              </Link>
            ) : (
              <>
                {user && (
                  <button
                    type="button"
                    className="sl-btn"
                    onClick={() => setReporting(true)}
                    aria-label="Report this channel"
                  >
                    <Icon name="flag" />
                  </button>
                )}
                <FollowButton
                  key={`${channel.username}-${channel.isFollowing}`}
                  username={channel.username}
                  initialFollowing={channel.isFollowing}
                  onChange={(isFollowing, followerCount) =>
                    setChannel((c) => (c ? { ...c, isFollowing, followerCount } : c))
                  }
                />
              </>
            )}
          </div>
        </div>
      </div>

      {reporting && (
        <ReportDialog
          target={{ targetType: 'USER', username: channel.username, label: channel.username }}
          onClose={() => setReporting(false)}
        />
      )}
      <div className="sl-section-head">
        <h2>{live ? 'Live now' : 'Offline'}</h2>
      </div>
      {live ? (
        <div className="sl-vgrid" style={{ gridTemplateColumns: 'minmax(0, 520px)' }}>
          <StreamCard stream={live} />
        </div>
      ) : (
        <p className="sl-muted">{channel.username} is not live right now.</p>
      )}

      {channel.upcoming.length > 0 && (
        <>
          <div className="sl-section-head">
            <h2>Upcoming streams</h2>
          </div>
          <div className="sl-upcoming-cards">
            {channel.upcoming.map((u) => {
              const d = new Date(u.scheduledFor!);
              return (
                <Link key={u.id} href={`/watch/${u.id}`} className="sl-upcoming-card">
                  <span className="sl-upcoming-date">
                    <b>{d.getDate()}</b>
                    {d.toLocaleDateString(undefined, { month: 'short' })}
                  </span>
                  <span className="sl-upcoming-text">
                    <b>{u.title}</b>
                    <small>
                      {scheduleLabel(u.scheduledFor!)}
                      {u.category ? ` · ${u.category.name}` : ''}
                      {u.isMature ? ' · 18+' : ''}
                    </small>
                  </span>
                </Link>
              );
            })}
          </div>
        </>
      )}

      <div className="sl-section-head">
        <h2>Replays</h2>
      </div>
      {past.length === 0 ? (
        <p className="sl-muted">No replays yet.</p>
      ) : (
        <div className="sl-vgrid">
          {past.map((r) => (
            <RecordingCard key={r.id} recording={r} />
          ))}
        </div>
      )}
    </>
  );
}
