'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Hls from 'hls.js';
import type { ChannelProfile, RecordingDTO, StreamDTO } from '@streamline/types';
import { api, ApiError } from '../../../../lib/api';
import { Avatar, StatusPill, formatViewers } from '../../../../components/app/ui';
import { Icon } from '../../../../components/app/Icon';
import { FollowButton } from '../../../../components/app/FollowButton';
import { ChatPanel } from '../../../../components/app/ChatPanel';
import { ReportDialog } from '../../../../components/app/ReportDialog';
import { useSession } from '../../../../lib/session';
import { useViewerHeartbeat } from '../../../../hooks/useViewerHeartbeat';

interface Level {
  index: number;
  height: number;
  bitrate: number;
}

const OFFLINE_TEXT: Record<StreamDTO['status'], [string, string]> = {
  OFFLINE: ['This stream is offline', 'Check back later.'],
  STARTING: ['Starting soon', 'The creator is getting ready. This page updates automatically.'],
  LIVE: ['', ''],
  ENDED: ['This broadcast has ended', 'No replay is available for this broadcast.']
};

export default function WatchPage() {
  const { id } = useParams<{ id: string }>();
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [stream, setStream] = useState<StreamDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [levels, setLevels] = useState<Level[]>([]);
  const [current, setCurrent] = useState<number>(-1); // level actually playing
  const [chosen, setChosen] = useState<number>(-1); // -1 = auto
  const [menuOpen, setMenuOpen] = useState(false);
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

  useEffect(() => {
    const video = videoRef.current;
    setLevels([]);
    setCurrent(-1);
    setChosen(-1);
    const src = latestUrl.current;
    if (!video || !playbackKey || !src) return;

    if (Hls.isSupported()) {
      const hls = new Hls({ lowLatencyMode: true });
      hlsRef.current = hls;
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        setLevels(
          data.levels
            .map((l, index) => ({ index, height: l.height, bitrate: l.bitrate }))
            .sort((a, b) => b.height - a.height)
        );
        video.play().catch(() => undefined);
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_e, data) => setCurrent(data.level));
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        const code = data.response?.code;
        if (code === 403 || code === 410) setPlayerEpoch((n) => n + 1);
        else if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
        else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
        else hls.destroy();
      });
      const timer = setInterval(() => {
        setLatency(Number.isFinite(hls.latency) && hls.latency > 0 ? hls.latency : null);
      }, 1000);
      return () => {
        clearInterval(timer);
        hls.destroy();
        hlsRef.current = null;
      };
    }
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src; // Safari plays HLS natively (it picks the quality itself)
    }
    return undefined;
  }, [playbackKey, playerEpoch]);

  const choose = (index: number) => {
    if (hlsRef.current) hlsRef.current.currentLevel = index;
    setChosen(index);
    setMenuOpen(false);
  };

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
          <Link href="/discover" className="sl-btn" style={{ marginTop: 12 }}>
            Back to Discover
          </Link>
        </div>
      </div>
    );
  }
  if (!stream) return <p className="sl-muted">Loading stream…</p>;

  const viewers = heartbeatCount ?? stream.viewerCount;
  const playingHeight = levels.find((l) => l.index === current)?.height;
  const [offTitle, offText] = OFFLINE_TEXT[stream.status];

  return (
    <div className="sl-watch">
      <div>
        <div className="sl-player">
          {live && stream.reconnecting ? (
            <div className="sl-player-state">
              <div>
                <b>The creator is reconnecting…</b>
                The stream will resume automatically.
              </div>
            </div>
          ) : live ? (
            <video key={playerEpoch} ref={videoRef} controls autoPlay muted playsInline />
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
          {live && (
            <div className="sl-player-tl">
              <span className="sl-badge sl-badge-live">Live</span>
              <span className="sl-badge sl-badge-dark">
                <Icon name="eye" size={13} />
                {formatViewers(viewers)} watching
              </span>
              {latency !== null && !stream.reconnecting && (
                <span className="sl-badge sl-badge-dark">{latency.toFixed(1)}s behind</span>
              )}
            </div>
          )}
          {live && !stream.reconnecting && levels.length > 1 && (
            <div className="sl-player-tr">
              <button
                type="button"
                className="sl-qbtn"
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                <Icon name="gear" size={15} />
                {chosen === -1
                  ? `Auto${playingHeight ? ` (${playingHeight}p)` : ''}`
                  : `${playingHeight ?? ''}p`}
              </button>
              {menuOpen && (
                <div className="sl-qmenu" role="menu">
                  <button
                    type="button"
                    className={chosen === -1 ? 'on' : ''}
                    onClick={() => choose(-1)}
                    role="menuitem"
                  >
                    Auto <span>{chosen === -1 && playingHeight ? `${playingHeight}p` : ''}</span>
                  </button>
                  {levels.map((l) => (
                    <button
                      type="button"
                      key={l.index}
                      className={chosen === l.index ? 'on' : ''}
                      onClick={() => choose(l.index)}
                      role="menuitem"
                    >
                      {l.height}p <span>{(l.bitrate / 1_000_000).toFixed(1)} Mbps</span>
                    </button>
                  ))}
                </div>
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
                  <StatusPill status={stream.status} />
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
