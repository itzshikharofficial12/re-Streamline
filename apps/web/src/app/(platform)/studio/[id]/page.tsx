'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { StreamDTO, StreamKeyInfo } from '@streamline/types';
import { api, ApiError } from '@/lib/api';
import { WhipPublisher, type PublisherState, type PublisherStats } from '@/lib/whip';
import { useRequireSession } from '@/lib/session';
import { Alert, StatusPill, formatViewers } from '@/components/app/ui';
import { Icon } from '@/components/app/Icon';
import { ChatPanel } from '@/components/app/ChatPanel';
import { useConfirm } from '@/components/app/primitives';
import { toast } from 'sonner';
import { PageSkeleton } from '@/components/app/primitives';

const RTMP_BASE = process.env.NEXT_PUBLIC_MEDIA_RTMP_URL || 'rtmp://localhost:1935';

type Mode = 'browser' | 'obs';

const errorText = (err: unknown, fallback: string) =>
  err instanceof ApiError || err instanceof Error ? err.message : fallback;

const CONNECTION_LABEL: Record<PublisherState, string> = {
  idle: 'Not connected',
  connecting: 'Connecting…',
  connected: 'Connected',
  failed: 'Connection failed',
  closed: 'Disconnected'
};

export default function StudioPage() {
  const confirm = useConfirm();
  const { id } = useParams<{ id: string }>();
  const { user } = useRequireSession();

  const [stream, setStream] = useState<StreamDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>('browser');

  const videoRef = useRef<HTMLVideoElement>(null);
  const mediaRef = useRef<MediaStream | null>(null);
  const [hasCamera, setHasCamera] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);

  const [pubState, setPubState] = useState<PublisherState>('idle');
  // Auto-reconnect bookkeeping (browser publishing only)
  const endingRef = useRef(false);
  const attemptsRef = useRef(0);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [videoStalled, setVideoStalled] = useState(false);
  const videoStalledRef = useRef(false);
  videoStalledRef.current = videoStalled;
  const [stats, setStats] = useState<PublisherStats | null>(null);
  const publisherRef = useRef<WhipPublisher | null>(null);
  if (!publisherRef.current)
    publisherRef.current = new WhipPublisher(setPubState, () => setVideoStalled(true));

  const [keyInfo, setKeyInfo] = useState<StreamKeyInfo | null>(null);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const isOwner = !!stream && !!user && stream.creator.id === user.id;
  const broadcasting = stream?.status === 'STARTING' || stream?.status === 'LIVE';

  useEffect(() => {
    if (!user) return;
    api.streams
      .get(id)
      .then(setStream)
      .catch((err) =>
        setLoadError(
          err instanceof ApiError && err.status === 404
            ? 'Stream not found.'
            : 'Could not load stream.'
        )
      );
    api.streamKey
      .get()
      .then(setKeyInfo)
      .catch(() => undefined);
  }, [id, user]);

  // Status polling (STARTING -> LIVE happens server-side once video arrives)
  useEffect(() => {
    if (!user) return;
    const timer = setInterval(() => {
      api.streams
        .get(id)
        .then(setStream)
        .catch(() => undefined);
    }, 3000);
    return () => clearInterval(timer);
  }, [id, user]);

  // Outgoing WebRTC stats while connected
  useEffect(() => {
    if (pubState !== 'connected') {
      setStats(null);
      return;
    }
    const timer = setInterval(() => {
      publisherRef.current
        ?.stats()
        .then(setStats)
        .catch(() => undefined);
    }, 1000);
    return () => clearInterval(timer);
  }, [pubState]);

  useEffect(() => {
    const publisher = publisherRef.current;
    return () => {
      void publisher?.stop();
      mediaRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (pubState !== 'connected' && pubState !== 'connecting') return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [pubState]);

  const enableCamera = async () => {
    setError(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        audio: { echoCancellation: true, noiseSuppression: true }
      });
      mediaRef.current = media;
      if (videoRef.current) videoRef.current.srcObject = media;
      setHasCamera(true);
      setMicOn(true);
      setCamOn(true);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      setError(
        name === 'NotAllowedError'
          ? 'Camera/microphone permission was denied. Allow access in your browser settings and try again.'
          : name === 'NotFoundError'
            ? 'No camera or microphone was found.'
            : 'Could not start the camera.'
      );
    }
  };

  const toggleTrack = (kind: 'audio' | 'video') => {
    const media = mediaRef.current;
    if (!media) return;
    const next = !(kind === 'audio' ? micOn : camOn);
    (kind === 'audio' ? media.getAudioTracks() : media.getVideoTracks()).forEach(
      (t) => (t.enabled = next)
    );
    if (kind === 'audio') setMicOn(next);
    else setCamOn(next);
  };

  const goLive = useCallback(async () => {
    endingRef.current = false;
    setError(null);
    if (mode === 'browser' && !mediaRef.current) {
      setError('Enable your camera first.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.streams.goLive(id);
      setStream(res.stream);
      if (mode === 'browser' && mediaRef.current) {
        await publisherRef.current!.start(mediaRef.current, res.publish.whipUrl, res.publish.token);
        toast.success('Connected. You will be live in a few seconds.');
      } else {
        toast.success('Ready. Press “Start Streaming” in OBS now.');
      }
    } catch (err) {
      setError(errorText(err, 'Could not go live'));
    } finally {
      setBusy(false);
    }
  }, [id, mode]);

  // Automatically re-establish the WHIP connection if it drops while broadcasting
  // (network blip, media server restart). Up to 5 attempts: 2s, 4s, 8s, 16s, 16s.
  useEffect(() => {
    if (pubState === 'connected') {
      attemptsRef.current = 0;
      setReconnectAttempt(0);
      setVideoStalled(false);
      return;
    }
    if (pubState !== 'failed' || endingRef.current || !broadcasting) return;
    if (mode !== 'browser' || !mediaRef.current) return;
    if (attemptsRef.current >= 5) {
      setError(
        videoStalledRef.current
          ? 'Your browser keeps failing to send video. Close other apps using the camera, then press Reconnect camera.'
          : 'Lost the connection to the media server. Check your network and press Reconnect camera.'
      );
      setReconnectAttempt(0);
      return;
    }
    const delay = Math.min(16000, 2000 * 2 ** attemptsRef.current);
    attemptsRef.current += 1;
    setReconnectAttempt(attemptsRef.current);
    const timer = setTimeout(() => void goLive(), delay);
    return () => clearTimeout(timer);
  }, [pubState, broadcasting, mode, goLive]);

  const endStream = async () => {
    endingRef.current = true;
    attemptsRef.current = 0;
    setReconnectAttempt(0);
    setVideoStalled(false);
    setError(null);
    setBusy(true);
    try {
      await publisherRef.current?.stop();
      const s = await api.streams.end(id);
      setStream(s);
      toast.success(s.status === 'ENDED' ? 'Broadcast ended.' : 'Stopped before going live.');
    } catch (err) {
      setError(errorText(err, 'Could not end the stream'));
    } finally {
      setBusy(false);
    }
  };

  const rotateKey = async () => {
    if (
      keyInfo?.exists &&
      !(await confirm({
        title: 'Generate a new stream key?',
        description: 'The old key stops working immediately. Update OBS with the new key.',
        confirmLabel: 'Generate new key',
        danger: true
      }))
    )
      return;
    try {
      const issued = await api.streamKey.rotate();
      setRevealedKey(issued.key);
      setKeyInfo(issued);
    } catch (err) {
      setError(errorText(err, 'Could not generate a key'));
    }
  };

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    toast.success('Copied to clipboard.');
  };

  if (loadError) {
    return (
      <>
        <Alert kind="error">{loadError}</Alert>
        <Link href="/studio/streams" className="sl-btn">
          Back to Studio
        </Link>
      </>
    );
  }
  if (!user || !stream) return <PageSkeleton cards={0} />;
  if (!isOwner) {
    return (
      <>
        <Alert kind="error">You can only open the Studio for your own streams.</Alert>
        <Link href={`/watch/${stream.id}`} className="sl-btn">
          Go to the watch page
        </Link>
      </>
    );
  }

  const obsKey = `${user.username}?user=publisher&pass=${revealedKey ?? '<your-stream-key>'}`;

  const live = stream.status === 'LIVE';
  const elapsed =
    live && stream.startedAt
      ? Math.max(0, Math.floor((now - new Date(stream.startedAt).getTime()) / 1000))
      : 0;
  const clock = `${Math.floor(elapsed / 3600)}:${String(Math.floor((elapsed % 3600) / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;

  // Overall health: browser → from WebRTC stats; OBS → whether the server receives video.
  const health: { label: string; tone: 'ok' | 'warn' | 'bad' | 'idle' } =
    mode === 'obs'
      ? live
        ? { label: 'Receiving video', tone: 'ok' }
        : stream.status === 'STARTING'
          ? { label: 'Waiting for encoder', tone: 'warn' }
          : { label: 'Encoder offline', tone: 'idle' }
      : pubState !== 'connected'
        ? { label: CONNECTION_LABEL[pubState], tone: pubState === 'failed' ? 'bad' : 'idle' }
        : stats?.lossRate != null && stats.lossRate > 0.05
          ? { label: 'Poor — packet loss', tone: 'bad' }
          : stats?.bitrateKbps != null && stats.bitrateKbps < 800
            ? { label: 'Fair — low bitrate', tone: 'warn' }
            : { label: 'Excellent', tone: 'ok' };

  const language = (() => {
    if (!stream.language) return null;
    try {
      return (
        new Intl.DisplayNames(undefined, { type: 'language' }).of(stream.language) ??
        stream.language
      );
    } catch {
      return stream.language;
    }
  })();

  const facts: [string, string][] = [
    ['Category', stream.category?.name ?? 'None'],
    [
      'Visibility',
      { PUBLIC: 'Public', UNLISTED: 'Unlisted', PRIVATE: 'Private' }[stream.visibility]
    ],
    ['Language', language ?? 'Not set'],
    ['Audience', stream.isMature ? '18+ only' : 'Everyone'],
    ['Replay', stream.recordReplay ? 'Saved' : 'Off'],
    ['Paid promotion', stream.paidPromotion ? 'Disclosed' : 'No'],
    ['Scheduled', stream.scheduledFor ? new Date(stream.scheduledFor).toLocaleString() : '—'],
    ['Last live', stream.startedAt ? new Date(stream.startedAt).toLocaleString() : 'Never']
  ];

  const tiles = [
    ['eye', 'Viewers', live ? formatViewers(stream.viewerCount) : '—'],
    ['users', 'Peak viewers', formatViewers(stream.peakViewers)],
    [
      'layers',
      'Bitrate',
      stats?.bitrateKbps != null ? `${(stats.bitrateKbps / 1000).toFixed(1)} Mbps` : '—'
    ],
    ['film', 'Frame rate', stats?.fps != null ? `${Math.round(stats.fps)} fps` : '—'],
    ['cam', 'Resolution', stats?.height ? `${stats.height}p` : '—'],
    [
      'wifiOff',
      'Packet loss',
      stats?.lossRate != null ? `${(stats.lossRate * 100).toFixed(1)}%` : '—'
    ]
  ] as const;

  return (
    <div className="sl-cr">
      {/* Compact header */}
      <header className="sl-cr-head">
        <div className="sl-cr-headline">
          <div className="sl-row" style={{ gap: 8 }}>
            <StatusPill status={stream.status} />
            {live && <span className="sl-sm-clock">{clock}</span>}
            {live && (
              <span className="sl-sm-viewers">
                <Icon name="eye" size={14} /> {formatViewers(stream.viewerCount)} watching
              </span>
            )}
          </div>
          <h1>{stream.title}</h1>
        </div>
        <div className="sl-cr-actions">
          <Link href={`/watch/${stream.id}`} target="_blank" className="sl-btn sl-btn-sm">
            <Icon name="external" size={14} />
            Watch page
          </Link>
          <Link href={`/studio/streams/${stream.id}/edit`} className="sl-btn sl-btn-sm">
            Edit
          </Link>
          {broadcasting ? (
            <button type="button" className="sl-cr-golive end" onClick={endStream} disabled={busy}>
              <span className="sl-golive-square" />
              {busy ? 'Ending…' : 'End stream'}
            </button>
          ) : (
            <button type="button" className="sl-cr-golive" onClick={goLive} disabled={busy}>
              <span className="sl-golive-dot" />
              {busy ? 'Starting…' : 'Go live'}
            </button>
          )}
        </div>
      </header>

      {error && <Alert kind="error">{error}</Alert>}
      {reconnectAttempt > 0 && (
        <Alert kind="error">
          {videoStalled ? 'Your browser stopped sending video.' : 'Connection lost.'} Reconnecting
          automatically (attempt {reconnectAttempt} of 5)… Viewers see “reconnecting” for up to 15
          seconds before the stream ends.
        </Alert>
      )}
      {stream.reconnecting && reconnectAttempt === 0 && mode === 'obs' && (
        <Alert kind="error">
          The media server lost your encoder. Restart streaming in OBS within 15 seconds.
        </Alert>
      )}

      <div className="sl-cr-grid">
        <div className="sl-cr-main">
          {/* Row 1: preview + details (YouTube control room) */}
          <section className="sl-panel sl-cr-top">
            <div className="sl-cr-preview">
              <div className="sl-cr-source">
                <div className="sl-seg sl-seg-sm" role="tablist" aria-label="Broadcast source">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'browser'}
                    className={mode === 'browser' ? 'on' : ''}
                    onClick={() => setMode('browser')}
                    disabled={broadcasting}
                  >
                    Webcam
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'obs'}
                    className={mode === 'obs' ? 'on' : ''}
                    onClick={() => setMode('obs')}
                    disabled={broadcasting}
                  >
                    Streaming software
                  </button>
                </div>
              </div>
              {mode === 'browser' ? (
                <div className="sl-cam sl-cr-cam">
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    style={{ display: hasCamera ? 'block' : 'none' }}
                  />
                  {!hasCamera && (
                    <div className="sl-cam-ph">
                      <Icon name="cam" size={28} />
                      <b>Camera preview</b>
                      <button
                        type="button"
                        className="sl-btn sl-btn-primary sl-btn-sm"
                        onClick={enableCamera}
                      >
                        Enable camera
                      </button>
                    </div>
                  )}
                  {live && hasCamera && <span className="sl-cam-live">● LIVE</span>}
                  {hasCamera && (
                    <div className="sl-cam-bar">
                      <button
                        type="button"
                        className={`sl-round ${micOn ? '' : 'off'}`}
                        onClick={() => toggleTrack('audio')}
                        aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                      >
                        <Icon name={micOn ? 'mic' : 'micOff'} />
                      </button>
                      <button
                        type="button"
                        className={`sl-round ${camOn ? '' : 'off'}`}
                        onClick={() => toggleTrack('video')}
                        aria-label={camOn ? 'Turn camera off' : 'Turn camera on'}
                      >
                        <Icon name={camOn ? 'cam' : 'camOff'} />
                      </button>
                    </div>
                  )}
                  {broadcasting && hasCamera && pubState !== 'connected' && (
                    <button
                      type="button"
                      className="sl-btn sl-btn-sm sl-cam-reconnect"
                      onClick={goLive}
                      disabled={busy}
                    >
                      Reconnect
                    </button>
                  )}
                </div>
              ) : (
                <div className="sl-cam sl-cr-cam sl-cr-encoder">
                  <div className="sl-cam-ph">
                    <Icon name="layers" size={28} />
                    <b>{live ? 'Receiving video from your encoder' : 'Waiting for your encoder'}</b>
                    <span>Server and stream key are below.</span>
                  </div>
                  {live && <span className="sl-cam-live">● LIVE</span>}
                </div>
              )}
            </div>

            <div className="sl-cr-details">
              <div className="sl-cr-details-head">
                <span>Stream details</span>
                <Link href={`/studio/streams/${stream.id}/edit`} className="sl-link">
                  Edit
                </Link>
              </div>
              <b className="sl-cr-title">{stream.title}</b>
              <p className="sl-cr-desc">{stream.description || 'No description.'}</p>
              {stream.tags.length > 0 && (
                <div className="sl-row" style={{ gap: 6 }}>
                  {stream.tags.slice(0, 6).map((t) => (
                    <span key={t} className="sl-tag-chip">
                      #{t}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <dl className="sl-cr-facts">
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* Row 2: stream health — the priority */}
          <section className="sl-panel">
            <div className="sl-panel-head">
              <h2>Stream health</h2>
              <span className={`sl-health-pill ${health.tone}`}>{health.label}</span>
            </div>
            <div className="sl-cr-health">
              {tiles.map(([icon, label, value]) => (
                <div key={label} className="sl-cr-tile">
                  <span className="sl-cr-tile-top">
                    <Icon name={icon} size={15} />
                    {label}
                  </span>
                  <b>{value}</b>
                </div>
              ))}
            </div>
            <div className="sl-quality-row">
              <span>Viewer qualities</span>
              {live && !stream.qualities.includes('source') ? (
                stream.qualities.map((q) => (
                  <span key={q} className="sl-quality-chip">
                    {q}
                  </span>
                ))
              ) : (
                <span className="sl-muted">
                  {live
                    ? 'Single quality — adaptive versions starting…'
                    : 'Available once you are live'}
                </span>
              )}
            </div>
          </section>

          {/* Encoder setup: only for streaming software */}
          {mode === 'obs' && (
            <section className="sl-panel">
              <div className="sl-panel-head">
                <h2>Encoder setup</h2>
                <span className="sl-muted">OBS, Streamlabs, vMix…</span>
              </div>
              <div className="sl-cr-obs">
                <div className="sl-field">
                  <label className="sl-label">Server URL</label>
                  <div className="sl-copy">
                    <code>{`${RTMP_BASE}/live`}</code>
                    <button
                      type="button"
                      className="sl-btn"
                      onClick={() => copy(`${RTMP_BASE}/live`)}
                      aria-label="Copy server"
                    >
                      <Icon name="copy" size={15} />
                    </button>
                  </div>
                </div>
                <div className="sl-field">
                  <label className="sl-label">Stream key</label>
                  {revealedKey ? (
                    <div className="sl-copy">
                      <code>{obsKey}</code>
                      <button
                        type="button"
                        className="sl-btn"
                        onClick={() => copy(obsKey)}
                        aria-label="Copy stream key"
                      >
                        <Icon name="copy" size={15} />
                      </button>
                    </div>
                  ) : (
                    <div className="sl-obs-key">
                      <span>
                        {keyInfo?.exists ? (
                          <>
                            Key set (<code>{keyInfo.prefix}…</code>). Shown only once — generate a
                            new one to see it.
                          </>
                        ) : (
                          'No stream key yet.'
                        )}
                      </span>
                      <button type="button" className="sl-btn sl-btn-sm" onClick={rotateKey}>
                        <Icon name="key" size={15} />
                        {keyInfo?.exists ? 'New key' : 'Generate key'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
              <p className="sl-field-hint" style={{ margin: 0 }}>
                In OBS: Settings → Stream → Custom, paste both, press <b>Go live</b> here, then{' '}
                <b>Start Streaming</b>. Recommended 720p/1080p, 30 fps, 2–6 Mbps, keyframe 2 s.
              </p>
            </section>
          )}
        </div>

        {/* Live chat column (YouTube-style) */}
        <aside className="sl-cr-side">
          <ChatPanel streamId={stream.id} open={broadcasting} className="sl-cr-chat" />
        </aside>
      </div>
    </div>
  );
}
