'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { SafeUser, Stream } from '@streamline/types';
import { api, ApiError } from '../../../lib/api';
import { Logo } from '../../../components/Logo';
import { useMediaManager } from '../../../hooks/useMediaManager';

// UUID v4 format verification regex
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUUID(val: string): boolean {
  return UUID_REGEX.test(val);
}

export default function CreatorStudioPage() {
  const router = useRouter();
  const params = useParams();
  const streamId = typeof params?.streamId === 'string' ? params.streamId : '';

  // Authentication State
  const [user, setUser] = useState<SafeUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  // Stream State
  const [stream, setStream] = useState<Stream | null>(null);
  const [streamLoading, setStreamLoading] = useState(true);

  // Error States: 'none' | 'malformed' | 'not-found' | 'unauthorized' | 'network-error'
  const [errorState, setErrorState] = useState<
    'none' | 'malformed' | 'not-found' | 'unauthorized' | 'network-error'
  >('none');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Copied Stream ID feedback
  const [copiedStreamId, setCopiedStreamId] = useState(false);

  // Local Video Preview Element Ref & Sync Logic
  const videoElementRef = useRef<HTMLVideoElement | null>(null);

  // Dedicated Browser Media Manager Hook
  const {
    cameraActive,
    micActive,
    isScreenSharing,
    previewSource,
    cameras,
    microphones,
    selectedCameraId,
    selectedMicId,
    audioLevel,
    isLoading: mediaLoading,
    error: mediaError,
    previewStream,
    startMedia,
    toggleCamera,
    toggleMicrophone,
    startScreenShare,
    stopScreenShare,
    selectCamera,
    selectMicrophone,
    switchPreviewSource,
    clearError: clearMediaError
  } = useMediaManager(false);

  const syncVideoPreview = useCallback(
    (video: HTMLVideoElement | null, stream: MediaStream | null) => {
      if (!video) return;

      // Ensure standard DOM properties are explicitly set for autoplay compliance
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;

      if (stream && stream.getVideoTracks().some((t) => t.readyState === 'live')) {
        if (video.srcObject !== stream) {
          video.srcObject = stream;
        }
        if (video.paused) {
          video.play().catch((err: unknown) => {
            // Autoplay rejection or pipeline abort is non-fatal
            if (err instanceof Error && err.name !== 'AbortError') {
              console.warn('Video preview play() rejected:', err.message);
            }
          });
        }
      } else {
        if (video.srcObject !== null) {
          video.srcObject = null;
        }
      }
    },
    []
  );

  // Callback ref: immediately attaches stream whenever the <video> DOM element mounts
  const setVideoRef = useCallback(
    (node: HTMLVideoElement | null) => {
      videoElementRef.current = node;
      if (node) {
        syncVideoPreview(node, previewStream);
      }
    },
    [previewStream, syncVideoPreview]
  );

  // Synchronize preview whenever previewStream or previewSource changes
  useEffect(() => {
    if (videoElementRef.current) {
      syncVideoPreview(videoElementRef.current, previewStream);
    }
  }, [previewStream, previewSource, syncVideoPreview]);

  // 1. Authenticate Broadcaster Session
  useEffect(() => {
    let mounted = true;

    async function checkAuth() {
      try {
        const profile = await api.auth.getMe();
        if (mounted) {
          setUser(profile);
          setAuthLoading(false);
        }
      } catch (err: unknown) {
        if (!mounted) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace('/login');
          return;
        }
        setAuthLoading(false);
        setErrorState('network-error');
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to authenticate broadcaster session'
        );
      }
    }

    checkAuth();

    return () => {
      mounted = false;
    };
  }, [router]);

  // 2. Fetch Stream Data & Verify Access
  const loadStream = useCallback(async () => {
    if (!streamId) return;

    // Check UUID format before making network request
    if (!isValidUUID(streamId)) {
      setErrorState('malformed');
      setStreamLoading(false);
      return;
    }

    setStreamLoading(true);
    setErrorState('none');
    setErrorMessage(null);

    try {
      const data = await api.streams.get(streamId);
      setStream(data);
      setErrorState('none');
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          router.replace('/login');
          return;
        }
        if (err.status === 403) {
          setErrorState('unauthorized');
          return;
        }
        if (err.status === 404) {
          setErrorState('not-found');
          return;
        }
        if (err.status === 400) {
          setErrorState('malformed');
          return;
        }
        setErrorState('network-error');
        setErrorMessage(err.message);
      } else {
        setErrorState('network-error');
        setErrorMessage('Unable to connect to broadcast gateway. Please check your connection.');
      }
    } finally {
      setStreamLoading(false);
    }
  }, [streamId, router]);

  useEffect(() => {
    if (user) {
      loadStream();
    }
  }, [user, loadStream]);

  // Copy Stream ID helper
  const handleCopyId = () => {
    if (!stream) return;
    navigator.clipboard.writeText(stream.id);
    setCopiedStreamId(true);
    setTimeout(() => setCopiedStreamId(false), 2000);
  };

  // Date formatter
  const formatDate = (isoString: string | null) => {
    if (!isoString) return '—';
    try {
      return new Date(isoString).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return isoString;
    }
  };

  // -------------------------------------------------------------
  // State 1: Full-Page Authentication & Initial Loading
  // -------------------------------------------------------------
  if (authLoading || (streamLoading && errorState === 'none')) {
    return (
      <div className="studio-error-container" aria-busy="true">
        <div className="studio-error-card">
          <div style={{ marginBottom: '1.25rem', display: 'inline-block' }}>
            <Logo variant="icon" size={36} />
          </div>
          <h1
            style={{
              fontSize: '1.25rem',
              fontWeight: 600,
              color: '#f5f7fa',
              marginBottom: '0.5rem'
            }}
          >
            Entering Creator Studio...
          </h1>
          <p style={{ color: '#929ba8', fontSize: '0.875rem' }}>
            Verifying broadcast stream authorization and loading studio environment.
          </p>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // State 2: Malformed Stream ID Error
  // -------------------------------------------------------------
  if (errorState === 'malformed') {
    return (
      <div className="studio-error-container">
        <div className="studio-error-card" role="alert">
          <svg
            className="studio-error-icon warning"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <h1>Invalid Stream Identifier</h1>
          <p>
            The stream parameter{' '}
            <code style={{ color: '#f5f7fa', fontFamily: 'var(--font-mono)' }}>
              {streamId || 'empty'}
            </code>{' '}
            is not a valid UUID format. Please return to the dashboard and launch an existing
            broadcast.
          </p>
          <div className="studio-error-actions">
            <Link href="/dashboard" className="btn-primary-cyan">
              ← Return to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // State 3: Stream Not Found Error (404)
  // -------------------------------------------------------------
  if (errorState === 'not-found') {
    return (
      <div className="studio-error-container">
        <div className="studio-error-card" role="alert">
          <svg
            className="studio-error-icon warning"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <h1>Stream Not Found</h1>
          <p>
            The broadcast stream with ID{' '}
            <code style={{ color: '#f5f7fa', fontFamily: 'var(--font-mono)' }}>{streamId}</code>{' '}
            could not be found. It may have been deleted or never existed.
          </p>
          <div className="studio-error-actions">
            <Link href="/dashboard" className="btn-primary-cyan">
              ← Return to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // State 4: Unauthorized Access / Tenant Isolation Error (403)
  // -------------------------------------------------------------
  if (errorState === 'unauthorized') {
    return (
      <div className="studio-error-container">
        <div className="studio-error-card" role="alert">
          <svg
            className="studio-error-icon danger"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          <h1>Unauthorized Broadcast Access</h1>
          <p>
            You do not have permission to access or broadcast to this stream. Streamline enforces
            tenant isolation; creators can only enter studio for broadcasts they created.
          </p>
          <div className="studio-error-actions">
            <Link href="/dashboard" className="btn-primary-cyan">
              ← Return to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // State 5: Recoverable Network / Gateway Error
  // -------------------------------------------------------------
  if (errorState === 'network-error' || !stream) {
    return (
      <div className="studio-error-container">
        <div className="studio-error-card" role="alert">
          <svg
            className="studio-error-icon danger"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <line x1="1" y1="1" x2="23" y2="23" />
            <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55" />
            <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39" />
            <path d="M10.71 5.05A16 16 0 0 1 22.58 9" />
            <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88" />
            <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
            <line x1="12" y1="20" x2="12.01" y2="20" />
          </svg>
          <h1>Studio Connection Failure</h1>
          <p>{errorMessage || 'Unable to establish connection with the broadcast gateway.'}</p>
          <div className="studio-error-actions">
            <button type="button" onClick={loadStream} className="btn-primary-cyan">
              Retry Connection
            </button>
            <Link href="/dashboard" className="btn-secondary-outline">
              ← Return to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // State 6: Successfully Loaded Functional Studio Shell
  // -------------------------------------------------------------
  return (
    <div className="studio-shell">
      {/* Top Studio Header Bar */}
      <header className="studio-header">
        <div className="studio-header-left">
          <Link href="/dashboard" className="studio-back-link" title="Return to Creator Dashboard">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
            <span>Dashboard</span>
          </Link>

          <div className="studio-header-divider" aria-hidden="true" />

          <Link href="/dashboard" title="Streamline Home" style={{ display: 'inline-flex' }}>
            <Logo variant="icon" size={20} />
          </Link>

          <div className="studio-header-title-group">
            <h1 className="studio-stream-title" title={stream.title}>
              {stream.title}
            </h1>

            {/* Lifecycle Status Badge */}
            <span
              className={`badge-status badge-status-${stream.status}`}
              title={`Status: ${stream.status}`}
            >
              {stream.status === 'live' && <span className="stream-live-dot" />}
              {stream.status}
            </span>

            {/* Visibility Badge */}
            <span
              className={`badge-visibility badge-visibility-${stream.visibility}`}
              title={`Visibility: ${stream.visibility}`}
            >
              {stream.visibility}
            </span>
          </div>
        </div>

        <div className="studio-header-right">
          <button
            type="button"
            onClick={handleCopyId}
            className="btn-secondary-outline"
            style={{ fontSize: '0.75rem', padding: '0.25rem 0.55rem' }}
            title="Copy Stream UUID"
          >
            {copiedStreamId ? 'Copied UUID' : `ID: ${stream.id.slice(0, 8)}...`}
          </button>

          {user && (
            <div className="studio-user-badge" title={`Broadcasting as ${user.email}`}>
              <span
                className="sidebar-avatar-circle"
                style={{ width: '22px', height: '22px', fontSize: '0.625rem' }}
              >
                {user.username.slice(0, 2).toUpperCase()}
              </span>
              <span>{user.username}</span>
            </div>
          )}
        </div>
      </header>

      {/* Main Studio Workspace Body */}
      <main className="studio-body">
        {/* Left / Center: Broadcast Stage Viewport */}
        <section className="studio-stage-panel" aria-label="Broadcast Preview Stage">
          {/* Device Error / Permission Alert Banner */}
          {mediaError && (
            <div className="studio-media-alert" role="alert">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <span>{mediaError.message}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => startMedia()}
                  className="studio-btn-active"
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                >
                  Retry Media
                </button>
                <button
                  type="button"
                  onClick={clearMediaError}
                  className="btn-secondary-outline"
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                  title="Dismiss alert"
                  aria-label="Dismiss alert"
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          <div className="studio-viewport">
            {/* Real HTML5 Local Video Element */}
            <video
              ref={setVideoRef}
              autoPlay
              muted
              playsInline
              onLoadedMetadata={(e) => {
                const vid = e.currentTarget;
                vid.muted = true;
                vid.play().catch(() => {});
              }}
              className={`studio-video-element ${previewSource === 'camera' ? 'studio-video-mirror' : ''}`}
              style={{
                display: previewSource !== 'none' ? 'block' : 'none'
              }}
            />

            {/* Top Left Overlay Badge */}
            <div className="studio-viewport-overlay-tl" style={{ zIndex: 10 }}>
              {previewSource === 'camera' && (
                <span
                  className="summary-live-badge"
                  style={{
                    backgroundColor: 'rgba(16, 185, 129, 0.2)',
                    borderColor: '#10b981',
                    color: '#10b981'
                  }}
                >
                  <span className="stream-live-dot" style={{ backgroundColor: '#10b981' }} /> CAM
                  PREVIEW
                </span>
              )}
              {previewSource === 'screen' && (
                <span
                  className="summary-live-badge"
                  style={{
                    backgroundColor: 'rgba(34, 211, 238, 0.2)',
                    borderColor: '#22d3ee',
                    color: '#22d3ee'
                  }}
                >
                  <span className="stream-live-dot" style={{ backgroundColor: '#22d3ee' }} /> SCREEN
                  SHARE
                </span>
              )}
              {previewSource === 'none' && <span className="studio-spec-badge">STAGE OFFLINE</span>}
            </div>

            {/* Top Right Overlay: Source Switcher & Spec Badge */}
            <div
              className="studio-viewport-overlay-tr"
              style={{ zIndex: 10, display: 'flex', alignItems: 'center', gap: '0.5rem' }}
            >
              {cameraActive && isScreenSharing && (
                <button
                  type="button"
                  onClick={() =>
                    switchPreviewSource(previewSource === 'screen' ? 'camera' : 'screen')
                  }
                  className="studio-switch-source-btn"
                  title="Switch viewport between Camera and Screen preview"
                >
                  {previewSource === 'screen' ? 'View Camera' : 'View Screen'}
                </button>
              )}
              <span className="studio-spec-badge">1080p60 • LOCAL STAGE</span>
            </div>

            {/* Inactive Stage Placeholder (rendered when previewSource === 'none') */}
            {previewSource === 'none' && (
              <div
                style={{
                  position: 'relative',
                  zIndex: 5,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center'
                }}
              >
                <svg
                  className="studio-viewport-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  aria-hidden="true"
                >
                  <path d="m22 8-6 4 6 4V8Z" />
                  <rect width="14" height="12" x="2" y="6" rx="2" />
                </svg>

                <h2 className="studio-viewport-title">Broadcast Stage Preview — Offline</h2>
                <p className="studio-viewport-desc">
                  Your camera and screen share are currently inactive. Turn on your camera or share
                  your screen using the controls below to begin staging your broadcast.
                </p>

                <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => startMedia()}
                    className="btn-primary-cyan"
                    style={{ fontSize: '0.8125rem', padding: '0.5rem 1rem' }}
                  >
                    Enable Camera & Mic
                  </button>
                  <button
                    type="button"
                    onClick={() => startScreenShare()}
                    className="btn-secondary-outline"
                    style={{ fontSize: '0.8125rem', padding: '0.5rem 1rem' }}
                  >
                    Share Screen
                  </button>
                </div>
              </div>
            )}

            {/* Asynchronous Media Loading Spinner Overlay */}
            {mediaLoading && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  backgroundColor: 'rgba(5, 5, 5, 0.75)',
                  zIndex: 20,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.75rem'
                }}
              >
                <div
                  className="stream-live-dot"
                  style={{ width: '12px', height: '12px', backgroundColor: '#22d3ee' }}
                />
                <span style={{ fontSize: '0.8125rem', color: '#f5f7fa' }}>
                  Accessing media devices...
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Right: Stream Inspector & Telemetry */}
        <aside className="studio-sidebar-panel" aria-label="Stream Telemetry & Information">
          <div>
            <h3>Stream Telemetry</h3>
            <p style={{ color: '#929ba8', fontSize: '0.8125rem', marginTop: '0.25rem' }}>
              Broadcast parameters verified through backend tenant access.
            </p>
          </div>

          <dl className="studio-meta-dl">
            <dt>Stream ID</dt>
            <dd style={{ fontFamily: 'var(--font-mono)' }}>{stream.id}</dd>

            <dt>Status</dt>
            <dd>
              <span className={`badge-status badge-status-${stream.status}`}>{stream.status}</span>
            </dd>

            <dt>Visibility</dt>
            <dd>
              <span className={`badge-visibility badge-visibility-${stream.visibility}`}>
                {stream.visibility}
              </span>
            </dd>

            <dt>Protocol</dt>
            <dd style={{ color: '#22d3ee' }}>WebRTC (WHIP)</dd>

            <dt>Ingest Gateway</dt>
            <dd>MediaMTX Ingest</dd>

            <dt>Created</dt>
            <dd>{formatDate(stream.createdAt)}</dd>

            <dt>Updated</dt>
            <dd>{formatDate(stream.updatedAt)}</dd>

            {stream.startedAt && (
              <>
                <dt>Started At</dt>
                <dd>{formatDate(stream.startedAt)}</dd>
              </>
            )}

            {stream.endedAt && (
              <>
                <dt>Ended At</dt>
                <dd>{formatDate(stream.endedAt)}</dd>
              </>
            )}
          </dl>

          {/* Local Media Capture Telemetry */}
          <div style={{ borderTop: '1px solid #20252c', paddingTop: '1rem' }}>
            <h4
              style={{
                fontSize: '0.8125rem',
                color: '#f5f7fa',
                marginBottom: '0.625rem',
                fontWeight: 600
              }}
            >
              Media Capture Hardware
            </h4>
            <dl className="studio-meta-dl">
              <dt>Video Input</dt>
              <dd style={{ color: cameraActive ? '#10b981' : '#64748b' }}>
                {cameraActive
                  ? cameras.find((c) => c.deviceId === selectedCameraId)?.label || 'Camera Active'
                  : 'Inactive'}
              </dd>

              <dt>Audio Input</dt>
              <dd style={{ color: micActive ? '#10b981' : '#64748b' }}>
                {micActive
                  ? microphones.find((m) => m.deviceId === selectedMicId)?.label || 'Mic Active'
                  : 'Inactive'}
              </dd>

              <dt>Screen Share</dt>
              <dd style={{ color: isScreenSharing ? '#22d3ee' : '#64748b' }}>
                {isScreenSharing ? 'Display Capture Active' : 'Inactive'}
              </dd>

              <dt>Stage Source</dt>
              <dd
                style={{
                  textTransform: 'capitalize',
                  color: previewSource !== 'none' ? '#22d3ee' : '#64748b'
                }}
              >
                {previewSource === 'none' ? 'Stage Offline' : previewSource}
              </dd>

              <dt>Audio Level</dt>
              <dd style={{ fontFamily: 'var(--font-mono)' }}>
                {micActive ? `${audioLevel}%` : '0%'}
              </dd>
            </dl>
          </div>

          <div className="studio-roadmap-box">
            <strong>Milestone 2 Active</strong>
            Browser media capture (camera, microphone audio meter, device selection, and screen
            capture) operational. Live WHIP WebRTC transport arrives in Milestone 3.
          </div>
        </aside>
      </main>

      {/* Bottom Device & Broadcast Control Bar */}
      <footer className="studio-control-bar" aria-label="Broadcast Studio Controls">
        <div>
          <Link
            href="/dashboard"
            className="btn-secondary-outline"
            style={{ fontSize: '0.8125rem' }}
          >
            ← Return to Dashboard
          </Link>
        </div>

        {/* Center Device Controls */}
        <div className="studio-controls-center">
          {/* Camera Controls Group */}
          <div className="studio-controls-group">
            <button
              type="button"
              onClick={toggleCamera}
              className={cameraActive ? 'studio-btn-active' : 'studio-btn-inactive'}
              title={cameraActive ? 'Turn off camera' : 'Turn on camera'}
              aria-label={cameraActive ? 'Turn off camera' : 'Turn on camera'}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                {cameraActive ? (
                  <>
                    <path d="m22 8-6 4 6 4V8Z" />
                    <rect width="14" height="12" x="2" y="6" rx="2" />
                  </>
                ) : (
                  <>
                    <path d="m2 2 20 20" />
                    <path d="M10.41 10.41a2 2 0 1 1-2.83-2.83" />
                    <path d="M22 8v8.6L16 12l6-4Z" />
                    <path d="M16 16v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2" />
                  </>
                )}
              </svg>
              <span>{cameraActive ? 'Camera On' : 'Camera Off'}</span>
            </button>

            {/* Camera Device Selector Dropdown */}
            <select
              aria-label="Select Camera Device"
              value={selectedCameraId || ''}
              onChange={(e) => selectCamera(e.target.value)}
              className="studio-device-select"
              disabled={cameras.length === 0}
              title={
                selectedCameraId
                  ? `Selected camera: ${cameras.find((c) => c.deviceId === selectedCameraId)?.label || selectedCameraId}`
                  : 'No camera detected'
              }
            >
              {cameras.length === 0 ? (
                <option value="" disabled>
                  No Camera
                </option>
              ) : (
                cameras.map((c, i) => (
                  <option key={c.deviceId || i} value={c.deviceId}>
                    {c.label || `Camera ${i + 1}`}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Microphone Controls Group */}
          <div className="studio-controls-group">
            <button
              type="button"
              onClick={() => {
                toggleMicrophone().catch((err) => {
                  console.error('Failed to toggle microphone:', err);
                });
              }}
              className={micActive ? 'studio-btn-active' : 'studio-btn-inactive'}
              title={micActive ? 'Turn off microphone' : 'Turn on microphone'}
              aria-label={micActive ? 'Turn off microphone' : 'Turn on microphone'}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                {!micActive ? (
                  <>
                    <line x1="2" y1="2" x2="22" y2="22" />
                    <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
                    <path d="M5 10v2a7 7 0 0 0 12 5" />
                    <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
                    <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
                    <line x1="12" y1="19" x2="12" y2="22" />
                  </>
                ) : (
                  <>
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" y1="19" x2="12" y2="22" />
                  </>
                )}
              </svg>
              <span>{micActive ? 'Mic On' : 'Mic Off'}</span>
            </button>

            {/* Real-time Audio Input Level Meter */}
            <div
              className="studio-mic-meter"
              title={`Input level: ${micActive ? audioLevel : 0}%`}
              aria-label="Microphone input level indicator"
            >
              <div
                className="studio-mic-meter-fill"
                style={{
                  width: `${micActive ? audioLevel : 0}%`
                }}
              />
            </div>

            {/* Microphone Device Selector Dropdown */}
            <select
              aria-label="Select Microphone Device"
              value={selectedMicId || ''}
              onChange={(e) => selectMicrophone(e.target.value)}
              className="studio-device-select"
              disabled={microphones.length === 0}
              title={
                selectedMicId
                  ? `Selected mic: ${microphones.find((m) => m.deviceId === selectedMicId)?.label || selectedMicId}`
                  : 'No microphone detected'
              }
            >
              {microphones.length === 0 ? (
                <option value="" disabled>
                  No Mic
                </option>
              ) : (
                microphones.map((m, i) => (
                  <option key={m.deviceId || i} value={m.deviceId}>
                    {m.label || `Microphone ${i + 1}`}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Screen Sharing Toggle Button */}
          <button
            type="button"
            onClick={isScreenSharing ? stopScreenShare : startScreenShare}
            className={isScreenSharing ? 'studio-btn-active-cyan' : 'studio-btn-inactive'}
            title={isScreenSharing ? 'Stop sharing screen' : 'Share your screen'}
            aria-label={isScreenSharing ? 'Stop sharing screen' : 'Share your screen'}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <rect width="20" height="14" x="2" y="3" rx="2" />
              <line x1="8" y1="21" x2="16" y2="21" />
              <line x1="12" y1="17" x2="12" y2="21" />
            </svg>
            <span>{isScreenSharing ? 'Stop Sharing' : 'Share Screen'}</span>
          </button>

          {/* Go Live Button (Explicitly Disabled for Milestone 2) */}
          <button
            type="button"
            disabled
            className="studio-btn-golive"
            title="Live broadcasting via WebRTC WHIP transport will activate in Milestone 3"
            aria-disabled="true"
          >
            <span className="stream-live-dot" style={{ backgroundColor: '#ef4444' }} />
            <span>Go Live (M3 — WHIP)</span>
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            fontSize: '0.75rem',
            color: '#929ba8'
          }}
        >
          <span
            className="topbar-system-dot"
            style={{
              backgroundColor: cameraActive || isScreenSharing ? '#10b981' : '#22d3ee'
            }}
          />
          <span>{cameraActive || isScreenSharing ? 'Local Media Active' : 'Devices Ready'}</span>
        </div>
      </footer>
    </div>
  );
}
