'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { ChannelProfile, RecordingDTO, StreamDTO } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { Avatar, StatusPill, formatViewers } from '@/components/app/ui';
import { Icon } from '@/components/app/Icon';
import { FollowButton } from '@/components/app/FollowButton';
import { ChatPanel } from '@/components/app/ChatPanel';
import dynamic from 'next/dynamic';

import { PlayerSkeleton } from '@/components/app/primitives';
import {
  AgeGate,
  PaidPromotionChip,
  UpcomingState,
  scheduleLabel,
  useAgeGate
} from '@/components/app/StreamNotices';
import { languageName } from '@/lib/language';
import { Languages } from 'lucide-react';
import { ReportDialog } from '@/components/app/ReportDialog';
import { useSession } from '@/lib/session';
import { useViewerHeartbeat } from '@/hooks/useViewerHeartbeat';

// The player (Video.js + hls.js) is large; load it only when a video is shown.
const VideoPlayer = dynamic(
  () => import('@/components/app/VideoPlayer').then((m) => m.VideoPlayer),
  { ssr: false, loading: () => <div className="sl-vplayer" /> }
);

const OFFLINE_TEXT: Record<StreamDTO['status'], [string, string]> = {
  OFFLINE: ['This stream is offline', 'Check back later.'],
  STARTING: ['Starting soon', 'The creator is getting ready. This page updates automatically.'],
  LIVE: ['', ''],
  ENDED: ['This broadcast has ended', 'No replay is available for this broadcast.']
};

export default function WatchPage() {
  const { id } = useParams<{ id: string }>();
  const [stream, setStream] = useState<StreamDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [channel, setChannel] = useState<ChannelProfile | null>(null);
  const [replay, setReplay] = useState<RecordingDTO | null>(null);
  const [reporting, setReporting] = useState(false);
  const { user } = useSession();
  // Bumped when the creator comes back from a reconnect, to rebuild the player cleanly.
  const [playerEpoch, setPlayerEpoch] = useState(0);
  const wasReconnecting = useRef(false);

  const live = stream?.status === 'LIVE';
  const [ageOk, confirmAge] = useAgeGate(id, !!stream?.isMature, stream?.creator.id);
  const heartbeatCount = useViewerHeartbeat(id, live && !stream?.reconnecting);
  const creatorName = stream?.creator.username;

  useEffect(() => {
    if (!creatorName) return;
    api.users
      .channel(creatorName)
      .then(setChannel)
      .catch(() => undefined);
  }, [creatorName]);

  const ended = stream?.status === 'ENDED';
  useEffect(() => {
    if (!ended) return;
    api.recordings
      .list({ streamId: id, limit: 1 })
      .then((r) => setReplay(r.recordings[0] ?? null))
      .catch(() => undefined);
  }, [ended, id]);

  useEffect(() => {
    const reconnecting = !!stream?.reconnecting;
    if (wasReconnecting.current && !reconnecting) setPlayerEpoch((n) => n + 1);
    wasReconnecting.current = reconnecting;
  }, [stream?.reconnecting]);

  // Poll the stream record so the page reacts to go-live / end / ladder becoming ready.
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const s = await api.streams.get(id);
        if (active) {
          setStream(s);
          setError(null);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof ApiError && err.status === 404
            ? 'Stream not found.'
            : 'Could not load this stream.'
        );
      }
    };
    void load();
    const timer = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id]);

  const playbackUrl = stream?.reconnecting ? null : (stream?.playbackUrl ?? null);
  // Live links are signed and re-signed hourly (`/hls/<expires>/<sig>/<user>/…`). Only
  // restart the player when the stream itself changes, not when the signature rotates;
  // an expired link (403/410) reloads with the latest one.
  const playbackKey = playbackUrl?.replace(/\/hls\/\d+\/[^/]+\//, '/hls/') ?? null;
  const latestUrl = useRef(playbackUrl);
  latestUrl.current = playbackUrl;

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  if (error) {
    return (
      <div className="sl-card">
        <div className="sl-empty">
          <b>{error}</b>
          <Link href="/" className="sl-btn" style={{ marginTop: 12 }}>
            Back to Discover
          </Link>
        </div>
      </div>
    );
  }
  if (!stream) return <PlayerSkeleton />;
  const upcoming =
    stream.status === 'OFFLINE' &&
    !!stream.scheduledFor &&
    new Date(stream.scheduledFor).getTime() > Date.now() - 15 * 60_000;

  const viewers = heartbeatCount ?? stream.viewerCount;
  const [offTitle, offText] = OFFLINE_TEXT[stream.status];

  return (
    <div className="sl-watch">
      <div>
        <div className="sl-player">
          {!ageOk ? (
            <AgeGate onConfirm={confirmAge} />
          ) : upcoming ? (
            <UpcomingState
              scheduledFor={stream.scheduledFor!}
              canFollow={!!channel && !channel.isSelf && !channel.isFollowing}
            />
          ) : live && stream.reconnecting ? (
            <div className="sl-player-state">
              <div>
                <b>The creator is reconnecting…</b>
                The stream will resume automatically.
              </div>
            </div>
          ) : live && stream.videoMissing ? (
            <div className="sl-player-state">
              <div>
                <b>The creator’s video isn’t coming through</b>
                They are live, but no picture is reaching StreamLine right now. This page updates on
                its own as soon as it does.
              </div>
            </div>
          ) : live && playbackKey && latestUrl.current ? (
            <VideoPlayer
              key={`${playbackKey}#${playerEpoch}`}
              src={latestUrl.current}
              live
              title={stream.title}
              onLatency={setLatency}
              onAuthExpired={() => setPlayerEpoch((n) => n + 1)}
            />
          ) : live ? (
            <div className="sl-player-state">
              <div>
                <b>Starting the video…</b>
              </div>
            </div>
          ) : (
            <div className="sl-player-state">
              <div>
                <b>{offTitle}</b>
                {stream.status === 'ENDED' && replay ? (
                  <Link
                    href={`/vod/${replay.id}`}
                    className="sl-btn sl-btn-primary"
                    style={{ marginTop: 12 }}
                  >
                    Watch the replay
                  </Link>
                ) : (
                  offText
                )}
              </div>
            </div>
          )}
          {live && ageOk && stream.paidPromotion && (
            <div className="sl-player-tr">
              <PaidPromotionChip overlay />
            </div>
          )}
          {live && (
            <div className="sl-player-tl">
              <span className="sl-badge sl-badge-live">Live</span>
              <span className="sl-badge sl-badge-dark">
                <Icon name="eye" size={13} />
                {formatViewers(viewers)} watching
              </span>
              {latency !== null && !stream.reconnecting && (
                <span className="sl-badge sl-badge-dark">
                  {latency < 60
                    ? `${latency.toFixed(1)}s behind`
                    : `${Math.floor(latency / 60)}:${String(Math.round(latency % 60)).padStart(2, '0')} behind`}
                </span>
              )}
            </div>
          )}
        </div>

        <div
          className="sl-row sl-between"
          style={{ alignItems: 'flex-start', marginTop: 18, gap: 20 }}
        >
          <div>
            <h2
              style={{ fontSize: 21, letterSpacing: '-0.02em', fontWeight: 600, marginBottom: 12 }}
            >
              {stream.title}
            </h2>
            <div className="sl-row" style={{ gap: 12 }}>
              <Link
                href={`/channel/${stream.creator.username}`}
                aria-label={`${stream.creator.username}'s channel`}
              >
                <Avatar name={stream.creator.username} size={46} />
              </Link>
              <div>
                <Link href={`/channel/${stream.creator.username}`}>
                  <b>{stream.creator.username}</b>
                </Link>
                {channel && (
                  <span className="sl-muted" style={{ fontSize: 13, marginLeft: 8 }}>
                    {formatViewers(channel.followerCount)} follower
                    {channel.followerCount === 1 ? '' : 's'}
                  </span>
                )}
                <div className="sl-row" style={{ gap: 8, marginTop: 4 }}>
                  {upcoming ? (
                    <span className="sl-badge sl-badge-soft">
                      Upcoming · {scheduleLabel(stream.scheduledFor!)}
                    </span>
                  ) : (
                    <StatusPill status={stream.status} />
                  )}
                  {stream.isMature && <span className="sl-badge sl-badge-mature">18+</span>}
                  {stream.paidPromotion && <PaidPromotionChip />}
                  {languageName(stream.language) && (
                    <span className="sl-badge sl-badge-soft">
                      <Languages size={12} /> {languageName(stream.language)}
                    </span>
                  )}
                  {stream.category && (
                    <span className="sl-badge sl-badge-soft">{stream.category.name}</span>
                  )}
                  {stream.tags.map((t) => (
                    <Link key={t} href={`/browse?tag=${t}`} className="sl-badge sl-badge-soft">
                      #{t}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="sl-row">
            <button type="button" className="sl-btn" onClick={share}>
              <Icon name="share" />
              {copied ? 'Link copied' : 'Share'}
            </button>
            {user && user.id !== stream.creator.id && (
              <button
                type="button"
                className="sl-btn"
                onClick={() => setReporting(true)}
                aria-label="Report this stream"
              >
                <Icon name="flag" />
                Report
              </button>
            )}
            {channel && (
              <FollowButton
                key={channel.username}
                username={channel.username}
                initialFollowing={channel.isFollowing}
                onChange={(_f, followerCount) =>
                  setChannel((c) => (c ? { ...c, followerCount } : c))
                }
              />
            )}
          </div>
        </div>

        {(stream.description || live) && (
          <div className="sl-card sl-mt">
            <div className="sl-card-body" style={{ lineHeight: 1.7 }}>
              {stream.description && <p className="sl-muted">{stream.description}</p>}
              {live && (
                <p
                  className="sl-subtle"
                  style={{ fontSize: 12.5, marginTop: stream.description ? 10 : 0 }}
                >
                  Quality:{' '}
                  {stream.qualities.includes('source')
                    ? 'single quality (multi-quality versions are being prepared or unavailable)'
                    : `adaptive — ${stream.qualities.join(', ')}`}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      <ChatPanel streamId={stream.id} open={live} />
      {reporting && (
        <ReportDialog
          target={{ targetType: 'STREAM', streamId: stream.id, label: 'stream' }}
          onClose={() => setReporting(false)}
        />
      )}
    </div>
  );
}
