'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

type HlsLike = { liveSyncPosition?: number | null };

interface DvrState {
  start: number;
  edge: number;
  pos: number;
}

const fmt = (s: number) => {
  const t = Math.max(0, Math.round(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  return h
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
};

/** Below this many seconds of rewind there is nothing worth scrubbing (single-quality passthrough). */
const MIN_WINDOW = 30;
/** Within this of the live edge counts as "live". */
const EDGE_SLACK = 4;

/**
 * YouTube-style rewind bar for live streams. The player's live skin has no timeline, so this
 * draws one over it from the video's seekable range (the DVR window the transcoder keeps) and
 * hls.js's live-sync position (the live edge). Dragging seeks; releasing near the end snaps
 * back to live. The skin's own LIVE button (red at the edge, grey when behind) jumps to live.
 */
export function LiveDvr({
  wrap,
  engine
}: {
  wrap: RefObject<HTMLDivElement | null>;
  engine: () => HlsLike | null;
}) {
  const [s, setS] = useState<DvrState | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const latest = useRef<DvrState | null>(null);
  latest.current = s;

  const video = () => wrap.current?.querySelector('video') ?? null;

  // The skin's LIVE button decides "live edge" with its own rules, which don't see the HLS
  // rewind window. Drive it from here: clicks jump to the edge, and the dot turns red at the
  // edge and grey when behind (class on the player wrapper, styled in app.css).
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const goLive = (e: Event) => {
      const t = e.target as HTMLElement | null;
      const st = latest.current;
      if (!st || !t?.closest('.media-live-button')) return;
      if (e instanceof KeyboardEvent && e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      const v = el.querySelector('video');
      if (!v) return;
      v.currentTime = st.edge;
      void v.play().catch(() => undefined);
    };
    el.addEventListener('click', goLive, true);
    el.addEventListener('keydown', goLive, true);
    return () => {
      el.removeEventListener('click', goLive, true);
      el.removeEventListener('keydown', goLive, true);
      el.classList.remove('sl-dvr-on', 'sl-at-live');
    };
  }, [wrap]);

  useEffect(() => {
    const t = setInterval(() => {
      const v = video();
      if (!v || !v.seekable.length) return setS(null);
      const start = v.seekable.start(0);
      const end = v.seekable.end(v.seekable.length - 1);
      const sync = engine()?.liveSyncPosition;
      const edge =
        typeof sync === 'number' && Number.isFinite(sync) && sync > start
          ? Math.min(sync, end)
          : end - 3;
      if (!Number.isFinite(start) || !Number.isFinite(edge) || edge - start < MIN_WINDOW)
        return setS(null);
      setS({ start, edge, pos: v.currentTime });
    }, 250);
    return () => clearInterval(t);
    // `wrap` and `engine` are stable refs/callbacks from the player.
  }, [wrap, engine]);

  const atEdge = !!s && drag === null && s.edge - s.pos < EDGE_SLACK;
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    el.classList.toggle('sl-dvr-on', !!s);
    el.classList.toggle('sl-at-live', atEdge);
  }, [wrap, s, atEdge]);

  if (!s) return null;
  const span = s.edge - s.start;
  const ratioAt = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r) return 1;
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width));
  };
  const posRatio = drag ?? Math.min(1, Math.max(0, (s.pos - s.start) / span));
  const behind = (ratio: number) => (1 - ratio) * span;
  const atLive = atEdge;

  const seekTo = (ratio: number) => {
    const v = video();
    if (!v) return;
    v.currentTime = ratio > 0.985 ? s.edge : s.start + ratio * span;
    void v.play().catch(() => undefined);
  };

  return (
    <div className={`sl-dvr ${drag !== null ? 'dragging' : ''}`} aria-hidden={false}>
      {!atLive && <span className="sl-dvr-label">−{fmt(behind(posRatio))}</span>}
      <div
        ref={track}
        className="sl-dvr-track"
        role="slider"
        tabIndex={0}
        aria-label="Rewind live stream"
        aria-valuemin={-Math.round(span)}
        aria-valuemax={0}
        aria-valuenow={-Math.round(behind(posRatio))}
        aria-valuetext={atLive ? 'Live' : `${fmt(behind(posRatio))} behind live`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(ratioAt(e.clientX));
        }}
        onPointerMove={(e) => {
          const r = ratioAt(e.clientX);
          setHover(r);
          if (drag !== null) setDrag(r);
        }}
        onPointerUp={(e) => {
          if (drag !== null) seekTo(ratioAt(e.clientX));
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          const v = video();
          if (!v) return;
          if (e.key === 'ArrowLeft') v.currentTime = Math.max(s.start, v.currentTime - 10);
          else if (e.key === 'ArrowRight') v.currentTime = Math.min(s.edge, v.currentTime + 10);
          else if (e.key === 'End') v.currentTime = s.edge;
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="sl-dvr-rail" />
        <div className="sl-dvr-fill" style={{ width: `${posRatio * 100}%` }} />
        <div className="sl-dvr-thumb" style={{ left: `${posRatio * 100}%` }} />
        {hover !== null && (
          <span className="sl-dvr-tip" style={{ left: `${hover * 100}%` }}>
            {hover > 0.985 ? 'Live' : `−${fmt(behind(hover))}`}
          </span>
        )}
      </div>
    </div>
  );
}
