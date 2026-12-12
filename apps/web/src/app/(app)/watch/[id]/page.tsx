'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Hls from 'hls.js';
import type { StreamDTO } from '@streamline/types';
import { api, ApiError } from '../../../../lib/api';
import { Avatar, StatusPill } from '../../../../components/app/ui';
import { Icon } from '../../../../components/app/Icon';

interface Level {
  index: number;
  height: number;
  bitrate: number;
}

const OFFLINE_TEXT: Record<StreamDTO['status'], [string, string]> = {
  OFFLINE: ['This stream is offline', 'Check back later.'],
  STARTING: ['Starting soon', 'The creator is getting ready. This page updates automatically.'],
  LIVE: ['', ''],
  ENDED: ['This broadcast has ended', 'Recordings are coming in a later phase.']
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

  const playbackUrl = stream?.playbackUrl ?? null;

  useEffect(() => {
    const video = videoRef.current;
    setLevels([]);
    setCurrent(-1);
    setChosen(-1);
    if (!video || !playbackUrl) return;

    if (Hls.isSupported()) {
      const hls = new Hls({ lowLatencyMode: true });
      hlsRef.current = hls;
      hls.loadSource(playbackUrl);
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
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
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
      video.src = playbackUrl; // Safari plays HLS natively (it picks the quality itself)
    }
    return undefined;
  }, [playbackUrl]);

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

  const live = stream.status === 'LIVE';
  const playingHeight = levels.find((l) => l.index === current)?.height;
  const [offTitle, offText] = OFFLINE_TEXT[stream.status];

  return (
    <div className="sl-watch">
      <div>
        <div className="sl-player">
          {live ? (
            <video ref={videoRef} controls autoPlay muted playsInline />
          ) : (
            <div className="sl-player-state">
              <div>
                <b>{offTitle}</b>
                {offText}
              </div>
            </div>
          )}
          {live && (
            <div className="sl-player-tl">
              <span className="sl-badge sl-badge-live">Live</span>
              {latency !== null && (
                <span className="sl-badge sl-badge-dark">{latency.toFixed(1)}s behind</span>
              )}
            </div>
          )}
          {live && levels.length > 1 && (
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
              <Avatar name={stream.creator.username} size={46} />
              <div>
                <b>{stream.creator.username}</b>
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
          <button type="button" className="sl-btn" onClick={share}>
            <Icon name="share" />
            {copied ? 'Link copied' : 'Share'}
          </button>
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

      <aside className="sl-card sl-chat" aria-label="Live chat">
        <div className="sl-chat-head">
          <span>Live chat</span>
          <span className="sl-badge sl-badge-soft">Soon</span>
        </div>
        <div className="sl-chat-body">
          <div>
            <Icon name="msg" size={28} />
            <p style={{ marginTop: 10 }}>Live chat is coming in Phase 4.</p>
          </div>
        </div>
        <div className="sl-chat-input">
          <input className="sl-input" placeholder="Chat is not available yet" disabled />
          <button type="button" className="sl-btn sl-btn-primary" disabled>
            Chat
          </button>
        </div>
      </aside>
    </div>
  );
}
