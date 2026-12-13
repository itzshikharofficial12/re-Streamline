'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { CategoryDTO, StreamDTO, StreamKeyInfo, StreamVisibility } from '@streamline/types';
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
  const [stats, setStats] = useState<PublisherStats | null>(null);
  const publisherRef = useRef<WhipPublisher | null>(null);
  if (!publisherRef.current) publisherRef.current = new WhipPublisher(setPubState);

  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [form, setForm] = useState({
    title: '',
    description: '',
    categoryId: '',
    tags: '',
    visibility: 'PUBLIC' as StreamVisibility
  });
  const [saving, setSaving] = useState(false);

  const [keyInfo, setKeyInfo] = useState<StreamKeyInfo | null>(null);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  const isOwner = !!stream && !!user && stream.creator.id === user.id;
  const broadcasting = stream?.status === 'STARTING' || stream?.status === 'LIVE';

  const fillForm = (s: StreamDTO) =>
    setForm({
      title: s.title,
      description: s.description ?? '',
      categoryId: s.category?.id ?? '',
      tags: s.tags.join(', '),
      visibility: s.visibility
    });

  useEffect(() => {
    if (!user) return;
    api.streams
      .get(id)
      .then((s) => {
        setStream(s);
        fillForm(s);
      })
      .catch((err) =>
        setLoadError(
          err instanceof ApiError && err.status === 404
            ? 'Stream not found.'
            : 'Could not load stream.'
        )
      );
    api.streams
      .categories()
      .then(setCategories)
      .catch(() => undefined);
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
      return;
    }
    if (pubState !== 'failed' || endingRef.current || !broadcasting) return;
    if (mode !== 'browser' || !mediaRef.current) return;
    if (attemptsRef.current >= 5) {
      setError(
        'Lost the connection to the media server. Check your network and press Reconnect camera.'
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

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const s = await api.streams.update(id, {
        title: form.title,
        description: form.description.trim() ? form.description : null,
        categoryId: form.categoryId || null,
        tags: form.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        visibility: form.visibility
      });
      setStream(s);
      fillForm(s);
      toast.success('Settings saved.');
    } catch (err) {
      setError(errorText(err, 'Could not save settings'));
    } finally {
      setSaving(false);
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
  const statusText: Record<StreamDTO['status'], string> = {
    OFFLINE: 'Preview your camera, then go live.',
    STARTING: 'Waiting for video to reach the server…',
    LIVE: 'You are live. Viewers can watch now.',
    ENDED: 'Last broadcast ended. You can go live again.'
  };

  return (
    <>
      <div className="sl-page-head">
        <div>
          <h2>{stream.title}</h2>
          <p>Stream from your browser. No extra software needed.</p>
        </div>
        <div className="sl-row">
          <StatusPill status={stream.status} />
          <Link href={`/watch/${stream.id}`} target="_blank" className="sl-btn sl-btn-sm">
            <Icon name="external" size={15} />
            Watch page
          </Link>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}
      {reconnectAttempt > 0 ? (
        <Alert kind="error">
          Connection lost. Reconnecting automatically (attempt {reconnectAttempt} of 5)… Viewers see
          “reconnecting” for up to 15 seconds before the stream ends.
        </Alert>
      ) : null}
      {stream.reconnecting && reconnectAttempt === 0 && mode === 'obs' && (
        <Alert kind="error">
          The media server lost your encoder. Restart streaming in OBS within 15 seconds.
        </Alert>
      )}

      <div className="sl-studio">
        <div>
          <div className="sl-segmented" role="tablist" aria-label="Broadcast source">
            <button
              type="button"
              className={mode === 'browser' ? 'on' : ''}
              onClick={() => setMode('browser')}
              disabled={broadcasting}
            >
              Browser camera
            </button>
            <button
              type="button"
              className={mode === 'obs' ? 'on' : ''}
              onClick={() => setMode('obs')}
              disabled={broadcasting}
            >
              OBS / encoder
            </button>
          </div>

          {mode === 'browser' ? (
            <div className="sl-cam">
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                style={{ display: hasCamera ? 'block' : 'none' }}
              />
              {!hasCamera && (
                <div className="sl-cam-ph">
                  <Icon name="cam" size={40} />
                  <b>Camera preview</b>
                  <div style={{ marginBottom: 16, fontSize: 13 }}>
                    Allow access to your camera and microphone
                  </div>
                  <button type="button" className="sl-btn sl-btn-primary" onClick={enableCamera}>
                    Enable camera
                  </button>
                </div>
              )}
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
            </div>
          ) : (
            <div className="sl-card">
              <div className="sl-card-body">
                <p className="sl-muted" style={{ marginBottom: 14 }}>
                  In OBS open <em>Settings → Stream</em>, choose <em>Custom</em>, and enter:
                </p>
                <div className="sl-field">
                  <label className="sl-label">Server</label>
                  <div className="sl-copy">
                    <code>{`${RTMP_BASE}/live`}</code>
                    <button
                      type="button"
                      className="sl-btn"
                      onClick={() => copy(`${RTMP_BASE}/live`)}
                    >
                      <Icon name="copy" size={15} />
                    </button>
                  </div>
                </div>
                <div className="sl-field">
                  <label className="sl-label">Stream key</label>
                  <div className="sl-copy">
                    <code>{obsKey}</code>
                    {revealedKey && (
                      <button type="button" className="sl-btn" onClick={() => copy(obsKey)}>
                        <Icon name="copy" size={15} />
                      </button>
                    )}
                  </div>
                </div>
                <p className="sl-subtle" style={{ fontSize: 12.5 }}>
                  {revealedKey
                    ? 'Press Go live here first, then Start Streaming in OBS.'
                    : 'Your key is only shown once: generate one in the Stream key panel, then press Go live here and Start Streaming in OBS.'}
                </p>
              </div>
            </div>
          )}

          <div className="sl-card sl-mt">
            <div className="sl-card-head">Stream settings</div>
            <div className="sl-card-body">
              <form onSubmit={save}>
                <div className="sl-form-2" style={{ gridTemplateColumns: '2fr 1fr' }}>
                  <div className="sl-field">
                    <label className="sl-label" htmlFor="s-title">
                      Title
                    </label>
                    <input
                      id="s-title"
                      className="sl-input"
                      required
                      maxLength={100}
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                    />
                  </div>
                  <div className="sl-field">
                    <label className="sl-label" htmlFor="s-cat">
                      Category
                    </label>
                    <select
                      id="s-cat"
                      className="sl-input"
                      value={form.categoryId}
                      onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                    >
                      <option value="">None</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="sl-form-2">
                  <div className="sl-field">
                    <label className="sl-label" htmlFor="s-tags">
                      Tags (comma separated)
                    </label>
                    <input
                      id="s-tags"
                      className="sl-input"
                      placeholder="typescript, webrtc"
                      value={form.tags}
                      onChange={(e) => setForm({ ...form, tags: e.target.value })}
                    />
                  </div>
                  <div className="sl-field">
                    <label className="sl-label" htmlFor="s-vis">
                      Visibility
                    </label>
                    <select
                      id="s-vis"
                      className="sl-input"
                      value={form.visibility}
                      onChange={(e) =>
                        setForm({ ...form, visibility: e.target.value as StreamVisibility })
                      }
                    >
                      <option value="PUBLIC">Public</option>
                      <option value="UNLISTED">Unlisted (link only)</option>
                      <option value="PRIVATE">Private (only you)</option>
                    </select>
                  </div>
                </div>
                <div className="sl-field">
                  <label className="sl-label" htmlFor="s-desc">
                    Description
                  </label>
                  <textarea
                    id="s-desc"
                    className="sl-input"
                    rows={3}
                    maxLength={2000}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </div>
                <button type="submit" className="sl-btn sl-btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save settings'}
                </button>
              </form>
            </div>
          </div>
        </div>

        <div className="sl-stack">
          <div className="sl-card">
            <div className="sl-card-body">
              {broadcasting ? (
                <button
                  type="button"
                  className="sl-btn sl-btn-lg sl-btn-block"
                  onClick={endStream}
                  disabled={busy}
                >
                  ■ {busy ? 'Ending…' : 'End stream'}
                </button>
              ) : (
                <button
                  type="button"
                  className="sl-btn sl-btn-live sl-btn-lg sl-btn-block"
                  onClick={goLive}
                  disabled={busy}
                >
                  ● {busy ? 'Starting…' : 'Go live'}
                </button>
              )}
              {broadcasting && mode === 'browser' && hasCamera && pubState !== 'connected' && (
                <button
                  type="button"
                  className="sl-btn sl-btn-sm sl-btn-block sl-mt"
                  onClick={goLive}
                  disabled={busy}
                >
                  Reconnect camera
                </button>
              )}
              <p
                className="sl-subtle"
                style={{ textAlign: 'center', marginTop: 10, fontSize: 12.5 }}
              >
                {statusText[stream.status]}
              </p>
            </div>
          </div>

          <div className="sl-card">
            <div className="sl-card-head">
              Stream health
              <span
                className={`sl-badge ${pubState === 'connected' ? 'sl-badge-primary' : 'sl-badge-soft'}`}
              >
                {mode === 'browser' ? CONNECTION_LABEL[pubState] : 'OBS'}
              </span>
            </div>
            <div className="sl-card-body">
              <div className="sl-health" style={{ marginBottom: 10 }}>
                <div>
                  <small>Viewers</small>
                  <b>{stream.status === 'LIVE' ? formatViewers(stream.viewerCount) : '—'}</b>
                </div>
                <div>
                  <small>Peak</small>
                  <b>{formatViewers(stream.peakViewers)}</b>
                </div>
              </div>
              <div className="sl-health">
                <div>
                  <small>Bitrate</small>
                  <b>
                    {stats?.bitrateKbps != null
                      ? `${(stats.bitrateKbps / 1000).toFixed(1)} Mbps`
                      : '—'}
                  </b>
                </div>
                <div>
                  <small>Frame rate</small>
                  <b>{stats?.fps != null ? `${Math.round(stats.fps)} fps` : '—'}</b>
                </div>
                <div>
                  <small>Resolution</small>
                  <b>{stats?.height ? `${stats.height}p` : '—'}</b>
                </div>
                <div>
                  <small>Packet loss</small>
                  <b>{stats?.lossRate != null ? `${(stats.lossRate * 100).toFixed(1)}%` : '—'}</b>
                </div>
              </div>
              <p className="sl-subtle" style={{ fontSize: 12.5, marginTop: 12 }}>
                Viewer qualities:{' '}
                {stream.status !== 'LIVE'
                  ? 'available once live'
                  : stream.qualities.includes('source')
                    ? 'single quality (adaptive versions starting…)'
                    : stream.qualities.join(' · ')}
              </p>
            </div>
          </div>

          <div className="sl-card">
            <div className="sl-card-head">Stream key</div>
            <div className="sl-card-body">
              <p className="sl-muted" style={{ fontSize: 13, marginBottom: 12 }}>
                Only needed for OBS or other encoders.
              </p>
              {revealedKey ? (
                <>
                  <div className="sl-copy">
                    <code>{revealedKey}</code>
                    <button type="button" className="sl-btn" onClick={() => copy(revealedKey)}>
                      <Icon name="copy" size={15} />
                    </button>
                  </div>
                  <p className="sl-subtle" style={{ fontSize: 12.5, margin: '8px 0 12px' }}>
                    Save it now. It will not be shown again.
                  </p>
                </>
              ) : (
                <p style={{ marginBottom: 12 }}>
                  {keyInfo?.exists ? (
                    <>
                      Current key starts with <code>{keyInfo.prefix}…</code>
                    </>
                  ) : (
                    'No stream key yet.'
                  )}
                </p>
              )}
              <button type="button" className="sl-btn sl-btn-sm" onClick={rotateKey}>
                <Icon name="key" size={15} />
                {keyInfo?.exists ? 'Generate new key' : 'Generate key'}
              </button>
            </div>
          </div>

          <ChatPanel
            streamId={stream.id}
            open={broadcasting}
            style={{ height: 460, minHeight: 0, position: 'relative', top: 0 }}
          />
        </div>
      </div>
    </>
  );
}
