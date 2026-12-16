'use client';

/**
 * StreamLine's video player, built on Video.js 10 (neutral skin) + hls.js.
 * - `live`: live preset (live-edge button, no timeline), low-latency hls.js, muted autoplay.
 * - otherwise: on-demand preset for replays.
 * The skin brings play/pause, volume, quality, fullscreen, picture-in-picture, keyboard
 * shortcuts and an error dialog. See ADR-0010.
 */
import '@videojs/react/video/neutral-skin.css';
import '@videojs/react/live-video/neutral-skin.css';
import { useEffect, useRef, type CSSProperties, type MutableRefObject } from 'react';
import { LiveVideoPlayer, NeutralLiveVideoSkin } from '@videojs/react/live-video';
import { NeutralVideoSkin, VideoPlayer as OnDemandPlayer } from '@videojs/react/video';
import { HlsJsVideo, type HlsJsAdapter } from '@videojs/react/media/hlsjs-video';
import { LiveDvr } from './LiveDvr';

type HlsLike = {
  latency?: number;
  on?: (
    event: string,
    cb: (e: unknown, data: { fatal?: boolean; response?: { code?: number } }) => void
  ) => void;
};

const SKIN_STYLE: CSSProperties = {
  width: '100%',
  aspectRatio: '16 / 9',
  // Hover/highlight on buttons and menu rows: a subtle light wash, not a solid colour block.
  ['--media-accent-color' as string]: 'rgba(255, 255, 255, 0.12)',
  ['--media-accent-text-color' as string]: '#fff',
  ['--media-border-radius' as string]: '0px',
  ['--media-font-family' as string]: 'var(--font-geist-sans), Inter, system-ui, sans-serif',
  ['--media-object-fit' as string]: 'contain'
};

/** Imperative handle for the page (seek from chat timestamps, resume, share at time). */
export interface PlayerControls {
  seek: (seconds: number) => void;
  play: () => void;
  currentTime: () => number;
}

export function VideoPlayer({
  src,
  live = false,
  title,
  onLatency,
  onAuthExpired,
  onPlay,
  onPause,
  onEnded,
  onTimeUpdate,
  startAt,
  controlsRef
}: {
  src: string;
  live?: boolean;
  title?: string;
  /** Live only: seconds behind the live edge, reported about once a second. */
  onLatency?: (seconds: number | null) => void;
  /** Signed live links expire (403/410); the parent reloads with a fresh one. */
  onAuthExpired?: () => void;
  /** Fires each time playback starts or resumes. */
  onPlay?: () => void;
  onPause?: (currentTime: number) => void;
  onEnded?: () => void;
  /** About 4 times a second while playing. */
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  /** Start position (seconds) once metadata is loaded. */
  startAt?: number | null;
  controlsRef?: MutableRefObject<PlayerControls | null>;
}) {
  const mediaRef = useRef<HlsJsAdapter>(null);
  const latencyCb = useRef(onLatency);
  const expiredCb = useRef(onAuthExpired);
  const cbs = useRef({ onPlay, onPause, onEnded, onTimeUpdate });
  cbs.current = { onPlay, onPause, onEnded, onTimeUpdate };
  const startRef = useRef(startAt);
  startRef.current = startAt;
  const wrap = useRef<HTMLDivElement>(null);
  latencyCb.current = onLatency;
  expiredCb.current = onAuthExpired;

  const video = () => wrap.current?.querySelector('video') ?? null;
  const engineRef = useRef(
    () =>
      (mediaRef.current as unknown as { engine?: { liveSyncPosition?: number | null } } | null)
        ?.engine ?? null
  );

  if (controlsRef) {
    controlsRef.current = {
      seek: (t) => {
        const v = video();
        if (!v) return;
        v.currentTime = Math.max(
          0,
          Math.min(t, Number.isFinite(v.duration) ? v.duration - 0.5 : t)
        );
        void v.play().catch(() => undefined);
      },
      play: () =>
        void video()
          ?.play()
          .catch(() => undefined),
      currentTime: () => video()?.currentTime ?? 0
    };
  }

  // Media events don't bubble, but capture listeners on the wrapper still see them.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let started = false;
    let last = 0;
    const target = (e: Event) => e.target as HTMLVideoElement;
    const onPlayE = () => cbs.current.onPlay?.();
    const onPauseE = (e: Event) => cbs.current.onPause?.(target(e).currentTime);
    const onEndedE = () => cbs.current.onEnded?.();
    const onTime = (e: Event) => {
      const v = target(e);
      const now = performance.now();
      if (now - last < 240) return;
      last = now;
      cbs.current.onTimeUpdate?.(v.currentTime, v.duration);
    };
    const onMeta = (e: Event) => {
      const t = startRef.current;
      if (!started && t && t > 0) {
        started = true;
        target(e).currentTime = t;
      }
    };
    const pairs: [string, (e: Event) => void][] = [
      ['play', onPlayE],
      ['pause', onPauseE],
      ['ended', onEndedE],
      ['timeupdate', onTime],
      ['seeked', onTime],
      ['loadedmetadata', onMeta]
    ];
    for (const [n, h] of pairs) el.addEventListener(n, h, true);
    return () => {
      for (const [n, h] of pairs) el.removeEventListener(n, h, true);
    };
  }, [src]);

  useEffect(() => {
    let hooked: HlsLike | null = null;
    const timer = setInterval(() => {
      const engine = (mediaRef.current as unknown as { engine?: HlsLike } | null)?.engine ?? null;
      if (engine && engine !== hooked && typeof engine.on === 'function') {
        hooked = engine;
        // Default quality (Settings → Playback): lock to the closest rung once levels are known.
        const want = typeof window !== 'undefined' ? localStorage.getItem('sl-quality') : null;
        const h = want && want !== 'auto' ? Number.parseInt(want, 10) : 0;
        if (h) {
          const apply = () => {
            const levels = (engine as { levels?: { height?: number }[] }).levels ?? [];
            if (!levels.length) return false;
            let best = 0;
            levels.forEach((l, i) => {
              if (Math.abs((l.height ?? 0) - h) < Math.abs((levels[best].height ?? 0) - h))
                best = i;
            });
            (engine as { currentLevel?: number }).currentLevel = best;
            return true;
          };
          if (!apply()) engine.on('hlsManifestParsed', () => void apply());
        }
        engine.on('hlsError', (_e, data) => {
          const code = data?.response?.code;
          if (data?.fatal && (code === 403 || code === 410)) expiredCb.current?.();
        });
      }
      if (live && latencyCb.current) {
        const l = engine?.latency;
        latencyCb.current(typeof l === 'number' && Number.isFinite(l) && l > 0 ? l : null);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [live, src]);

  const media = (
    <HlsJsVideo
      mediaRef={mediaRef}
      source={{
        src,
        type: 'application/vnd.apple.mpegurl',
        // Live: start near the edge and never jump forward on its own, so viewers can stay
        // behind after rewinding (the DVR window can be many minutes long).
        engine: {
          hlsJs: live
            ? {
                lowLatencyMode: true,
                liveSyncDurationCount: 3,
                liveMaxLatencyDurationCount: Infinity
              }
            : {}
        }
      }}
      autoPlay
      muted={live}
      playsInline
      aria-label={title}
    />
  );

  return (
    <div className="sl-vplayer" ref={wrap}>
      {live ? (
        <LiveVideoPlayer>
          {/* Inside the skin so moving over the rewind bar keeps the controls visible. */}
          <NeutralLiveVideoSkin style={SKIN_STYLE}>
            {media}
            <LiveDvr wrap={wrap} engine={engineRef.current} />
          </NeutralLiveVideoSkin>
        </LiveVideoPlayer>
      ) : (
        <OnDemandPlayer>
          <NeutralVideoSkin style={SKIN_STYLE}>{media}</NeutralVideoSkin>
        </OnDemandPlayer>
      )}
    </div>
  );
}
