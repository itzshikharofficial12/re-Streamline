import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MediaManager } from '../src/lib/mediaManager.js';

// -------------------------------------------------------------
// Mock Implementations of Web Media APIs for Testing
// -------------------------------------------------------------

class MockMediaStreamTrack {
  public enabled = true;
  public readyState: 'live' | 'ended' = 'live';
  public onended: (() => void) | null = null;

  constructor(
    public readonly kind: 'video' | 'audio',
    public readonly id: string = `track_${Math.random().toString(36).substring(2, 9)}`,
    public readonly label: string = `${kind}_track`
  ) {}

  public stop(): void {
    this.readyState = 'ended';
    if (this.onended) {
      this.onended();
    }
  }
}

class MockMediaStream {
  private tracks: MockMediaStreamTrack[];

  constructor(tracks: MockMediaStreamTrack[] = []) {
    this.tracks = [...tracks];
  }

  public getTracks(): MockMediaStreamTrack[] {
    return [...this.tracks];
  }

  public getVideoTracks(): MockMediaStreamTrack[] {
    return this.tracks.filter((t) => t.kind === 'video');
  }

  public getAudioTracks(): MockMediaStreamTrack[] {
    return this.tracks.filter((t) => t.kind === 'audio');
  }

  public addTrack(track: MockMediaStreamTrack): void {
    this.tracks.push(track);
  }

  public removeTrack(track: MockMediaStreamTrack): void {
    this.tracks = this.tracks.filter((t) => t !== track);
  }
}

interface MockMediaDevicesEnv {
  getUserMediaFailError?: Error;
  videoError?: Error;
  audioError?: Error;
  getDisplayMediaFailError?: Error;
  deviceList: Array<{
    deviceId: string;
    kind: 'videoinput' | 'audioinput';
    label: string;
    groupId: string;
  }>;
  deviceChangeListeners: Set<() => void>;
  acquiredTracks: MockMediaStreamTrack[];
  createdAudioContexts: Array<{ state: 'running' | 'suspended' | 'closed' }>;
}

function createMockEnvironment(): MockMediaDevicesEnv {
  const env: MockMediaDevicesEnv = {
    deviceList: [
      { deviceId: 'cam_1', kind: 'videoinput', label: 'FaceTime HD Camera', groupId: 'grp_1' },
      { deviceId: 'cam_2', kind: 'videoinput', label: 'OBS Virtual Camera', groupId: 'grp_2' },
      { deviceId: 'mic_1', kind: 'audioinput', label: 'MacBook Pro Microphone', groupId: 'grp_1' },
      { deviceId: 'mic_2', kind: 'audioinput', label: 'USB Studio Condenser Mic', groupId: 'grp_3' }
    ],
    deviceChangeListeners: new Set(),
    acquiredTracks: [],
    createdAudioContexts: []
  };

  const mockNavigator = {
    mediaDevices: {
      getUserMedia: async (constraints: MediaStreamConstraints) => {
        if (env.getUserMediaFailError) {
          throw env.getUserMediaFailError;
        }

        const tracks: MockMediaStreamTrack[] = [];
        if (constraints.video) {
          if (env.videoError) {
            throw env.videoError;
          }
          const deviceId =
            typeof constraints.video === 'object' && 'deviceId' in constraints.video
              ? (constraints.video.deviceId as { exact?: string; ideal?: string })?.exact ||
                (constraints.video.deviceId as { exact?: string; ideal?: string })?.ideal ||
                'cam_default'
              : 'cam_default';
          const track = new MockMediaStreamTrack(
            'video',
            `video_${deviceId}`,
            `Camera (${deviceId})`
          );
          tracks.push(track);
          env.acquiredTracks.push(track);
        }

        if (constraints.audio) {
          if (env.audioError) {
            throw env.audioError;
          }
          const deviceId =
            typeof constraints.audio === 'object' && 'deviceId' in constraints.audio
              ? (constraints.audio.deviceId as { exact?: string; ideal?: string })?.exact ||
                (constraints.audio.deviceId as { exact?: string; ideal?: string })?.ideal ||
                'mic_default'
              : 'mic_default';
          const track = new MockMediaStreamTrack('audio', `audio_${deviceId}`, `Mic (${deviceId})`);
          tracks.push(track);
          env.acquiredTracks.push(track);
        }

        return new MockMediaStream(tracks);
      },

      getDisplayMedia: async (_constraints?: DisplayMediaStreamOptions) => {
        if (env.getDisplayMediaFailError) {
          throw env.getDisplayMediaFailError;
        }
        const track = new MockMediaStreamTrack('video', 'screen_track_1', 'Entire Screen (1080p)');
        env.acquiredTracks.push(track);
        return new MockMediaStream([track]);
      },

      enumerateDevices: async () => {
        return [...env.deviceList];
      },

      addEventListener: (event: string, listener: () => void) => {
        if (event === 'devicechange') {
          env.deviceChangeListeners.add(listener);
        }
      },

      removeEventListener: (event: string, listener: () => void) => {
        if (event === 'devicechange') {
          env.deviceChangeListeners.delete(listener);
        }
      }
    }
  };

  // Mock Web Audio API
  class MockAudioContext {
    public state: 'running' | 'suspended' | 'closed' = 'running';

    constructor() {
      env.createdAudioContexts.push(this);
    }

    public async resume() {
      this.state = 'running';
    }
    public async close() {
      this.state = 'closed';
    }
    public createMediaStreamSource(_stream: unknown) {
      return {
        connect: (_dest: unknown) => {},
        disconnect: () => {}
      };
    }
    public createAnalyser() {
      return {
        fftSize: 256,
        smoothingTimeConstant: 0.4,
        frequencyBinCount: 128,
        getByteFrequencyData: (arr: Uint8Array) => {
          arr.fill(64); // Simulate 50% volume speech input
        },
        connect: (_dest: unknown) => {},
        disconnect: () => {}
      };
    }
  }

  // Inject into global scope safely via Object.defineProperty
  Object.defineProperty(globalThis, 'navigator', {
    value: mockNavigator,
    configurable: true,
    writable: true
  });
  Object.defineProperty(globalThis, 'MediaStream', {
    value: MockMediaStream,
    configurable: true,
    writable: true
  });
  Object.defineProperty(globalThis, 'AudioContext', {
    value: MockAudioContext,
    configurable: true,
    writable: true
  });
  Object.defineProperty(globalThis, 'window', {
    value: globalThis,
    configurable: true,
    writable: true
  });
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    value: (cb: () => void) => setTimeout(cb, 16) as unknown as number,
    configurable: true,
    writable: true
  });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', {
    value: (id: number) => clearTimeout(id),
    configurable: true,
    writable: true
  });

  return env;
}

// -------------------------------------------------------------
// Test Suite: Browser Media Manager
// -------------------------------------------------------------

describe('Creator Studio Browser Media Manager (Milestone 2)', () => {
  let env: MockMediaDevicesEnv;
  let manager: MediaManager;

  beforeEach(() => {
    env = createMockEnvironment();
    manager = new MediaManager();
  });

  afterEach(() => {
    manager.dispose();
  });

  // 1. Camera permission granted
  it('1. Camera permission granted — should activate camera track and update preview source to camera', async () => {
    await manager.startCamera('cam_1');

    const state = manager.getState();
    assert.equal(state.cameraActive, true);
    assert.equal(state.previewSource, 'camera');
    assert.equal(state.selectedCameraId, 'cam_1');
    assert.equal(state.error, null);

    const stream = manager.getActiveStream();
    assert.ok(stream);
    assert.equal(stream.getVideoTracks().length, 1);
    assert.equal(stream.getVideoTracks()[0].readyState, 'live');
  });

  // 1b. Camera permission denied
  it('1b. Camera permission denied — should capture PERMISSION_DENIED error state', async () => {
    const permError = new Error('Permission denied');
    permError.name = 'NotAllowedError';
    env.getUserMediaFailError = permError;

    await assert.rejects(async () => {
      await manager.startCamera();
    });

    const state = manager.getState();
    assert.equal(state.cameraActive, false);
    assert.ok(state.error);
    assert.equal(state.error?.type, 'PERMISSION_DENIED');
    assert.match(state.error?.message, /permission.*denied/i);
  });

  // 2. Microphone permission granted and denied
  it('2. Microphone permission granted — should activate audio track and keep track unmuted', async () => {
    await manager.startMicrophone('mic_1');

    const state = manager.getState();
    assert.equal(state.micActive, true);
    assert.equal(state.micMuted, false);
    assert.equal(state.selectedMicId, 'mic_1');

    const stream = manager.getActiveStream();
    assert.ok(stream);
    assert.equal(stream.getAudioTracks().length, 1);
    assert.equal(stream.getAudioTracks()[0].enabled, true);
  });

  it('2b. Microphone permission denied — should record PERMISSION_DENIED error state', async () => {
    const permError = new Error('Microphone blocked');
    permError.name = 'NotAllowedError';
    env.getUserMediaFailError = permError;

    await assert.rejects(async () => {
      await manager.startMicrophone();
    });

    const state = manager.getState();
    assert.equal(state.micActive, false);
    assert.equal(state.error?.type, 'PERMISSION_DENIED');
  });

  // 3. No camera or microphone available
  it('3. Device not found — should map NotFoundError to DEVICE_NOT_FOUND', async () => {
    const notFoundError = new Error('No video devices found');
    notFoundError.name = 'NotFoundError';
    env.getUserMediaFailError = notFoundError;

    await assert.rejects(async () => {
      await manager.startCamera();
    });

    const state = manager.getState();
    assert.equal(state.error?.type, 'DEVICE_NOT_FOUND');
    assert.match(state.error?.message, /no camera was detected/i);
  });

  // 4. Device discovery and selection
  it('4. Device enumeration & selection — should populate cameras, mics, and support switching devices', async () => {
    const { cameras, microphones } = await manager.enumerateDevices();

    assert.equal(cameras.length, 2);
    assert.equal(microphones.length, 2);
    assert.equal(cameras[0].label, 'FaceTime HD Camera');
    assert.equal(microphones[1].label, 'USB Studio Condenser Mic');

    // Start with default camera
    await manager.startCamera('cam_1');
    assert.equal(manager.getState().selectedCameraId, 'cam_1');

    // Switch camera
    await manager.selectCamera('cam_2');
    assert.equal(manager.getState().selectedCameraId, 'cam_2');
    assert.equal(manager.getState().cameraActive, true);

    // Verify old track was stopped and new track is active
    const oldTrack = env.acquiredTracks.find((t) => t.id === 'video_cam_1');
    const newTrack = env.acquiredTracks.find((t) => t.id === 'video_cam_2');
    assert.ok(oldTrack);
    assert.ok(newTrack);
    assert.equal(oldTrack.readyState, 'ended');
    assert.equal(newTrack.readyState, 'live');
  });

  // 5. Camera enable and disable
  it('5. Camera toggle — should turn camera on and off and release hardware tracks', async () => {
    await manager.startCamera('cam_1');
    assert.equal(manager.getState().cameraActive, true);
    assert.equal(manager.getState().previewSource, 'camera');

    // Stop camera
    manager.stopCamera();
    assert.equal(manager.getState().cameraActive, false);
    assert.equal(manager.getState().previewSource, 'none');

    const track = env.acquiredTracks.find((t) => t.id === 'video_cam_1');
    assert.ok(track);
    assert.equal(track.readyState, 'ended');
  });

  // 6. Microphone mute/unmute
  it('6. Microphone mute/unmute — should toggle track.enabled without stopping the audio track', async () => {
    await manager.startMicrophone('mic_1');
    const stream = manager.getActiveStream();
    assert.ok(stream);
    const audioTrack = stream.getAudioTracks()[0];

    assert.equal(manager.getState().micMuted, false);
    assert.equal(audioTrack.enabled, true);

    // Mute
    manager.toggleMicMute();
    assert.equal(manager.getState().micMuted, true);
    assert.equal(audioTrack.enabled, false);
    assert.equal(manager.getState().audioLevel, 0);

    // Unmute
    manager.toggleMicMute();
    assert.equal(manager.getState().micMuted, false);
    assert.equal(audioTrack.enabled, true);
  });

  // 7. Screen-share start and stop
  it('7. Screen-share start and stop — should capture screen and restore camera preview on stop', async () => {
    // 1. First enable camera
    await manager.startCamera('cam_1');
    assert.equal(manager.getState().previewSource, 'camera');

    // 2. Start screen share
    await manager.startScreenShare();
    assert.equal(manager.getState().isScreenSharing, true);
    assert.equal(manager.getState().previewSource, 'screen');

    const screenTrack = env.acquiredTracks.find((t) => t.id === 'screen_track_1');
    assert.ok(screenTrack);
    assert.equal(screenTrack.readyState, 'live');

    // 3. Stop screen share via studio control
    manager.stopScreenShare();
    assert.equal(manager.getState().isScreenSharing, false);
    // Camera was active, so preview source restores to camera
    assert.equal(manager.getState().previewSource, 'camera');
    assert.equal(screenTrack.readyState, 'ended');
  });

  // 8. Browser-initiated screen-share termination (ended event)
  it('8. Browser native stop-sharing — should detect track.ended and revert preview gracefully', async () => {
    await manager.startCamera('cam_1');
    await manager.startScreenShare();
    assert.equal(manager.getState().isScreenSharing, true);

    // Simulate user clicking native browser "Stop sharing" chrome banner
    const screenTrack = env.acquiredTracks.find((t) => t.id === 'screen_track_1');
    assert.ok(screenTrack);
    screenTrack.stop(); // triggers track.onended()

    assert.equal(manager.getState().isScreenSharing, false);
    assert.equal(manager.getState().previewSource, 'camera');
  });

  // 9. Source switching without leaking or terminating needed tracks
  it('9. Source switching — should keep both camera and screen tracks alive when switching preview', async () => {
    await manager.startCamera('cam_1');
    await manager.startScreenShare();
    assert.equal(manager.getState().previewSource, 'screen');

    // Switch preview back to camera while screen is still actively sharing
    manager.switchPreviewSource('camera');
    assert.equal(manager.getState().previewSource, 'camera');
    assert.equal(manager.getState().isScreenSharing, true);
    assert.equal(manager.getState().cameraActive, true);

    const camTrack = env.acquiredTracks.find((t) => t.id === 'video_cam_1');
    const screenTrack = env.acquiredTracks.find((t) => t.id === 'screen_track_1');
    assert.equal(camTrack?.readyState, 'live');
    assert.equal(screenTrack?.readyState, 'live');

    // Switch back to screen
    manager.switchPreviewSource('screen');
    assert.equal(manager.getState().previewSource, 'screen');
    assert.equal(camTrack?.readyState, 'live');
    assert.equal(screenTrack?.readyState, 'live');
  });

  // 10. Media cleanup on component unmount / dispose
  it('10. Lifecycle disposal — should cleanly stop all hardware tracks, close audio context, and clear state', async () => {
    await manager.startCamera('cam_1');
    await manager.startMicrophone('mic_1');
    await manager.startScreenShare();

    assert.equal(manager.getState().cameraActive, true);
    assert.equal(manager.getState().micActive, true);
    assert.equal(manager.getState().isScreenSharing, true);

    // Unmount / Dispose
    manager.dispose();

    assert.equal(manager.getState().cameraActive, false);
    assert.equal(manager.getState().micActive, false);
    assert.equal(manager.getState().isScreenSharing, false);
    assert.equal(manager.getActiveStream(), null);

    // Confirm all tracks were stopped
    for (const track of env.acquiredTracks) {
      assert.equal(track.readyState, 'ended');
    }
  });

  // 11. Unsupported browser APIs
  it('11. Unsupported browser APIs — should fail gracefully with NOT_SUPPORTED error', async () => {
    // Override navigator to simulate an environment without mediaDevices
    const oldNavigator = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true
    });

    const unsupportedManager = new MediaManager();
    await unsupportedManager.initializeMedia();

    const state = unsupportedManager.getState();
    assert.equal(state.error?.type, 'NOT_SUPPORTED');

    unsupportedManager.dispose();
    Object.defineProperty(globalThis, 'navigator', {
      value: oldNavigator,
      configurable: true,
      writable: true
    });
  });

  // 12. Media acquisition errors & device busy handling
  it('12. Device busy error — should map NotReadableError to DEVICE_BUSY', async () => {
    const busyError = new Error('Device in use by another app');
    busyError.name = 'NotReadableError';
    env.getUserMediaFailError = busyError;

    await assert.rejects(async () => {
      await manager.startCamera();
    });

    const state = manager.getState();
    assert.equal(state.error?.type, 'DEVICE_BUSY');
    assert.match(state.error?.message, /currently in use by another application/i);

    // Clear error
    manager.clearError();
    assert.equal(manager.getState().error, null);
  });

  // 13. Regression: Camera, microphone, and screen-sharing remain active beyond 3-second period
  it('13. Regression — camera, mic, and screen share remain active beyond the initial 3-second period', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });

    try {
      await manager.startCamera('cam_1');
      await manager.startMicrophone('mic_1');
      await manager.startScreenShare();

      const camTrack = env.acquiredTracks.find((t) => t.id === 'video_cam_1');
      const micTrack = env.acquiredTracks.find((t) => t.id === 'audio_mic_1');
      const screenTrack = env.acquiredTracks.find((t) => t.id === 'screen_track_1');

      assert.equal(camTrack?.readyState, 'live');
      assert.equal(micTrack?.readyState, 'live');
      assert.equal(screenTrack?.readyState, 'live');

      // Fast-forward past the 3-second window to 6,000ms
      mock.timers.tick(6000);

      // Verify all tracks and state remain live without premature cleanup
      assert.equal(camTrack?.readyState, 'live');
      assert.equal(micTrack?.readyState, 'live');
      assert.equal(screenTrack?.readyState, 'live');

      const state = manager.getState();
      assert.equal(state.cameraActive, true);
      assert.equal(state.micActive, true);
      assert.equal(state.isScreenSharing, true);
      assert.equal(state.error, null);
    } finally {
      mock.timers.reset();
    }
  });

  // 14. Regression: Preview stream receives video track without audio to prevent feedback loop
  it('14. Regression — previewStream contains only video track and attaches safely to video.srcObject', async () => {
    await manager.startCamera('cam_1');
    await manager.startMicrophone('mic_1');

    const previewStream = manager.getPreviewStream();
    assert.ok(previewStream);
    assert.equal(previewStream.getVideoTracks().length, 1);
    assert.equal(previewStream.getAudioTracks().length, 0); // Must NOT contain audio track
    assert.equal(previewStream.getVideoTracks()[0].id, 'video_cam_1');

    // Simulate mock HTML5 video element with muted property
    const mockVideo = {
      srcObject: null as MediaStream | null,
      muted: false,
      autoplay: false,
      playsInline: false,
      paused: true,
      async play() {
        this.paused = false;
      }
    };

    // Attach preview
    mockVideo.srcObject = previewStream;
    mockVideo.muted = true;
    mockVideo.autoplay = true;
    mockVideo.playsInline = true;
    await mockVideo.play();

    assert.equal(mockVideo.srcObject, previewStream);
    assert.equal(mockVideo.muted, true);
    assert.equal(mockVideo.paused, false);

    // Switch to screen share
    await manager.startScreenShare();
    const screenPreview = manager.getPreviewStream();
    assert.ok(screenPreview);
    assert.equal(screenPreview.getVideoTracks()[0].id, 'screen_track_1');
    assert.equal(screenPreview.getAudioTracks().length, 0);
  });

  // 15. Regression: Preview attachment works when video element mounts after capture begins
  it('15. Regression — attaches existing previewStream when video element mounts after capture has started', async () => {
    // Capture begins while video DOM element is unmounted (e.g. during auth/stream loading)
    await manager.startCamera('cam_1');
    const existingPreviewStream = manager.getPreviewStream();
    assert.ok(existingPreviewStream);

    // Later, video element mounts into DOM and invokes ref callback
    let attachedStream: unknown = null;
    let isMuted = false;

    const mockVideoNode = {
      srcObject: null as unknown,
      muted: false,
      autoplay: false,
      playsInline: false,
      paused: true,
      async play() {
        this.paused = false;
      }
    };

    const setVideoRef = (node: typeof mockVideoNode | null) => {
      if (node) {
        node.muted = true;
        node.srcObject = manager.getPreviewStream();
        attachedStream = node.srcObject;
        isMuted = node.muted;
      }
    };

    setVideoRef(mockVideoNode);

    assert.equal(attachedStream, existingPreviewStream);
    assert.equal(isMuted, true);
  });

  // 16. Regression: Ordinary re-renders and audio metering do not stop active tracks or mutate previewStream
  it('16. Regression — state updates and audio metering do not recreate previewStream or stop tracks', async () => {
    await manager.startCamera('cam_1');
    await manager.startMicrophone('mic_1');

    const originalPreviewStream = manager.getPreviewStream();
    const originalVideoTrack = originalPreviewStream?.getVideoTracks()[0];
    const originalAudioTrack = manager.getActiveStream()?.getAudioTracks()[0];

    // Trigger state changes: mute mic, enumerate devices
    manager.toggleMicMute();
    await manager.enumerateDevices();
    manager.toggleMicMute();

    const currentPreviewStream = manager.getPreviewStream();
    // Reference should be preserved to avoid HTML5 video pipeline reload
    assert.equal(currentPreviewStream, originalPreviewStream);
    assert.equal(currentPreviewStream?.getVideoTracks()[0], originalVideoTrack);
    assert.equal(originalVideoTrack?.readyState, 'live');
    assert.equal(originalAudioTrack?.readyState, 'live');
  });

  // 17. Regression: Camera / microphone toggles do not stop unrelated tracks
  it('17. Regression — camera and microphone controls do not stop unrelated tracks', async () => {
    await manager.startCamera('cam_1');
    await manager.startMicrophone('mic_1');

    const audioTrack = env.acquiredTracks.find((t) => t.id === 'audio_mic_1');
    const videoTrack = env.acquiredTracks.find((t) => t.id === 'video_cam_1');

    // Stop camera
    manager.stopCamera();
    assert.equal(videoTrack?.readyState, 'ended');
    // Audio track must remain live!
    assert.equal(audioTrack?.readyState, 'live');
    assert.equal(manager.getState().micActive, true);

    // Restart camera
    await manager.startCamera('cam_1');
    const newVideoTrack = env.acquiredTracks.find(
      (t) => t.id === 'video_cam_1' && t !== videoTrack
    );
    assert.equal(newVideoTrack?.readyState, 'live');
    assert.equal(audioTrack?.readyState, 'live');

    // Stop microphone
    manager.stopMicrophone();
    assert.equal(audioTrack?.readyState, 'ended');
    // Camera track must remain live!
    assert.equal(newVideoTrack?.readyState, 'live');
    assert.equal(manager.getState().cameraActive, true);
  });

  // 18. Regression: Late permission resolution after unmount does not leak tracks
  it('18. Regression — late getUserMedia resolution after dispose stops acquired tracks immediately', async () => {
    let resolveCapture!: (stream: MockMediaStream) => void;
    const pendingPromise = new Promise<MockMediaStream>((resolve) => {
      resolveCapture = resolve;
    });

    // Mock delayed getUserMedia that hangs
    const originalGetUserMedia = (
      globalThis.navigator as unknown as { mediaDevices: { getUserMedia: unknown } }
    ).mediaDevices.getUserMedia;
    (
      globalThis.navigator as unknown as { mediaDevices: { getUserMedia: unknown } }
    ).mediaDevices.getUserMedia = () => pendingPromise;

    const lateManager = new MediaManager();
    const startPromise = lateManager.startCamera();

    // Studio unmounts while permission was pending
    lateManager.dispose();

    // Now user grants permission late
    const lateTrack = new MockMediaStreamTrack('video', 'late_video_track', 'Late Camera');
    env.acquiredTracks.push(lateTrack);
    resolveCapture(new MockMediaStream([lateTrack]));

    await startPromise;

    // The late track must be stopped immediately upon resolution
    assert.equal(lateTrack.readyState, 'ended');
    assert.equal(lateManager.getActiveStream(), null);

    // Restore original getUserMedia
    (
      globalThis.navigator as unknown as { mediaDevices: { getUserMedia: unknown } }
    ).mediaDevices.getUserMedia = originalGetUserMedia;
  });

  // 19. Regression: "Enable Camera & Mic" button works even after React StrictMode remount dispose
  it('19. Regression — clicking Enable Camera & Mic reactivates and acquires devices after React StrictMode remount disposal', async () => {
    // Simulate React StrictMode mount -> unmount cleanup cycle
    manager.dispose();
    assert.equal(manager.isDisposed, true);

    // User clicks "Enable Camera & Mic"
    await manager.initializeMedia();

    // Manager must reactivate and successfully acquire devices
    assert.equal(manager.isDisposed, false);
    assert.equal(manager.getState().cameraActive, true);
    assert.equal(manager.getState().micActive, true);
    assert.equal(manager.getState().previewSource, 'camera');
    assert.ok(manager.getPreviewStream());
    assert.equal(manager.getPreviewStream()?.getVideoTracks().length, 1);
    assert.equal(manager.getActiveStream()?.getAudioTracks().length, 1);
  });

  // 20. Regression: Independent fallback when microphone acquisition fails
  it('20. Regression — microphone failure allows camera-only fallback without aborting video preview', async () => {
    const micDeniedError = new Error('Microphone permission denied by user');
    micDeniedError.name = 'NotAllowedError';
    env.audioError = micDeniedError;

    await manager.initializeMedia();

    // Camera must still be acquired and preview rendered
    assert.equal(manager.getState().cameraActive, true);
    assert.equal(manager.getState().micActive, false);
    assert.equal(manager.getState().previewSource, 'camera');
    assert.ok(manager.getPreviewStream());
    assert.equal(manager.getPreviewStream()?.getVideoTracks()[0].readyState, 'live');

    // Actionable error for audio must be visible
    assert.equal(manager.getState().error?.type, 'PERMISSION_DENIED');
    assert.equal(manager.getState().error?.deviceKind, 'audio');
  });

  // 21. Regression: Repeated clicks do not create duplicate streams or replace active live tracks
  it('21. Regression — repeated clicks do not create duplicate streams or replace active live tracks', async () => {
    await manager.startCamera('cam_1');
    const initialVideoTrack = manager.getPreviewStream()?.getVideoTracks()[0];
    assert.ok(initialVideoTrack);

    // Repeat click on startCamera
    await manager.startCamera('cam_1');
    const currentVideoTrack = manager.getPreviewStream()?.getVideoTracks()[0];
    assert.equal(currentVideoTrack, initialVideoTrack);

    // Microphone repeated clicks
    await manager.startMicrophone('mic_1');
    const initialAudioTrack = manager.getActiveStream()?.getAudioTracks()[0];
    assert.ok(initialAudioTrack);

    await manager.startMicrophone('mic_1');
    const currentAudioTrack = manager.getActiveStream()?.getAudioTracks()[0];
    assert.equal(currentAudioTrack, initialAudioTrack);

    // Screen sharing repeated clicks
    await manager.startScreenShare();
    const initialScreenTrack = manager.getPreviewStream()?.getVideoTracks()[0];
    assert.ok(initialScreenTrack);

    await manager.startScreenShare();
    const currentScreenTrack = manager.getPreviewStream()?.getVideoTracks()[0];
    assert.equal(currentScreenTrack, initialScreenTrack);
  });

  // 22. Regression: OverconstrainedError produces clear device error state
  it('22. Regression — OverconstrainedError produces clear device error state with actionable message', async () => {
    const overconstrained = new Error('Requested constraints cannot be satisfied');
    overconstrained.name = 'OverconstrainedError';
    env.getUserMediaFailError = overconstrained;

    await assert.rejects(manager.startCamera('cam_1'));
    assert.equal(manager.getState().error?.type, 'DEVICE_NOT_FOUND');
    assert.match(manager.getState().error?.message || '', /settings are not supported/);
  });

  // 23. Regression: Screen sharing starts cleanly, stops cleanly, and restores camera preview
  it('23. Regression — screen sharing starts cleanly, stops cleanly, and restores camera preview', async () => {
    await manager.startCamera('cam_1');
    assert.equal(manager.getState().previewSource, 'camera');

    await manager.startScreenShare();
    assert.equal(manager.getState().previewSource, 'screen');
    assert.equal(manager.getState().isScreenSharing, true);

    manager.stopScreenShare();
    assert.equal(manager.getState().isScreenSharing, false);
    // Automatically restores camera preview
    assert.equal(manager.getState().previewSource, 'camera');
    assert.ok(manager.getPreviewStream());
    assert.equal(manager.getPreviewStream()?.getVideoTracks()[0].readyState, 'live');
  });

  // 24. Criterion 1: Clicking Mic Off stops all studio-owned microphone tracks
  it('24. Mic Off stops all studio-owned microphone tracks — calls track.stop(), detaches from stream, and clears track reference', async () => {
    await manager.startMicrophone('mic_1');
    const track = manager.getAudioTrack();
    assert.ok(track);
    assert.equal(track.readyState, 'live');
    assert.equal(manager.isMicActive(), true);

    // Click Mic Off (via toggleMicrophone)
    await manager.toggleMicrophone();

    // The audio track must immediately be stopped so Chrome / OS releases the microphone hardware handle
    assert.equal(track.readyState, 'ended');
    assert.equal(manager.getAudioTrack(), null);
    assert.equal(manager.isMicActive(), false);
    // Active stream must have no audio tracks remaining
    assert.equal(manager.getActiveStream()?.getAudioTracks().length || 0, 0);
    // No live audio tracks remain in the environment
    const liveTracks = env.acquiredTracks.filter(
      (t) => t.kind === 'audio' && t.readyState === 'live'
    );
    assert.equal(liveTracks.length, 0);
  });

  // 25. Criterion 2: The camera remains active when Mic Off is clicked
  it('25. Camera isolation — clicking Mic Off leaves active camera video track and preview alive and untouched', async () => {
    await manager.startCamera('cam_1');
    await manager.startMicrophone('mic_1');

    const videoTrack = manager.getVideoTrack();
    const audioTrack = manager.getAudioTrack();
    assert.ok(videoTrack);
    assert.ok(audioTrack);
    assert.equal(videoTrack.readyState, 'live');
    assert.equal(audioTrack.readyState, 'live');

    // Click Mic Off
    await manager.toggleMicrophone();

    // Audio track must be stopped
    assert.equal(audioTrack.readyState, 'ended');
    assert.equal(manager.isMicActive(), false);

    // Video track must remain LIVE and preview source must remain camera
    assert.equal(videoTrack.readyState, 'live');
    assert.equal(manager.getState().cameraActive, true);
    assert.equal(manager.getState().previewSource, 'camera');
    assert.ok(manager.getPreviewStream());
    assert.equal(manager.getPreviewStream()?.getVideoTracks()[0].readyState, 'live');
    assert.equal(manager.getActiveStream()?.getVideoTracks()[0].readyState, 'live');
  });

  // 26. Criterion 3: Audio meter and microphone status update correctly
  it('26. Audio meter & status update — Mic Off disconnects Web Audio, sets level to 0%, and transitions state to inactive', async () => {
    await manager.startMicrophone('mic_1');
    const audioCtx = env.createdAudioContexts[env.createdAudioContexts.length - 1];
    assert.ok(audioCtx);
    assert.equal(audioCtx.state, 'running');
    assert.equal(manager.getState().micActive, true);

    // Turn Mic Off
    await manager.toggleMicrophone();

    // Audio level must be reset to 0%, state inactive, audio context closed
    assert.equal(manager.getState().micActive, false);
    assert.equal(manager.getState().audioLevel, 0);
    assert.equal(audioCtx.state, 'closed');
  });

  // 27. Criterion 4: Clicking Mic On again reacquires the microphone
  it('27. Mic On again — reacquires valid live microphone track, restores audio meter, and handles permission denial', async () => {
    // 1. Acquire and turn off
    await manager.startMicrophone('mic_1');
    await manager.toggleMicrophone();
    assert.equal(manager.isMicActive(), false);

    // 2. Click Mic On again
    await manager.toggleMicrophone();
    const newTrack = manager.getAudioTrack();
    assert.ok(newTrack);
    assert.equal(newTrack.readyState, 'live');
    assert.equal(newTrack.enabled, true);
    assert.equal(manager.isMicActive(), true);

    const newCtx = env.createdAudioContexts[env.createdAudioContexts.length - 1];
    assert.ok(newCtx);
    assert.equal(newCtx.state, 'running');

    // 3. Turn off and test permission denial on reacquire
    await manager.toggleMicrophone();
    const deniedErr = new Error('Microphone permission denied');
    deniedErr.name = 'NotAllowedError';
    env.audioError = deniedErr;

    await assert.rejects(manager.toggleMicrophone());
    assert.equal(manager.getState().error?.type, 'PERMISSION_DENIED');
    assert.equal(manager.getState().micActive, false);
  });

  // 28. Criterion 5: Repeated toggles do not leak microphone tracks or audio resources
  it('28. Repeated toggles — alternating Mic On / Mic Off does not leak duplicate audio tracks or Web Audio contexts', async () => {
    // Repeated toggle cycles
    await manager.toggleMicrophone(); // On
    await manager.toggleMicrophone(); // Off
    await manager.toggleMicrophone(); // On
    await manager.toggleMicrophone(); // Off
    await manager.toggleMicrophone(); // On

    assert.equal(manager.isMicActive(), true);

    // Exactly 1 live audio track exists in the environment
    const liveAudioTracks = env.acquiredTracks.filter(
      (t) => t.kind === 'audio' && t.readyState === 'live'
    );
    assert.equal(liveAudioTracks.length, 1);

    // Only 1 running Web Audio context
    const runningContexts = env.createdAudioContexts.filter((c) => c.state === 'running');
    assert.equal(runningContexts.length, 1);

    // Concurrent/duplicate calls do not create duplicate tracks
    await Promise.all([manager.startMicrophone('mic_1'), manager.startMicrophone('mic_1')]);
    const liveTracksAfterConcurrent = env.acquiredTracks.filter(
      (t) => t.kind === 'audio' && t.readyState === 'live'
    );
    assert.equal(liveTracksAfterConcurrent.length, 1);
  });

  // 29. Criterion 6: Pending permission request cannot silently reactivate the microphone after the user turns it off
  it('29. Pending acquisition safety — late permission resolution cannot silently reactivate mic after user clicked Mic Off', async () => {
    const originalGetUserMedia = (
      globalThis.navigator as unknown as { mediaDevices: { getUserMedia: unknown } }
    ).mediaDevices.getUserMedia;

    let resolvePendingCapture!: (stream: MockMediaStream) => void;
    const pendingPromise = new Promise<MediaStream>((resolve) => {
      resolvePendingCapture = resolve as unknown as (stream: MockMediaStream) => void;
    });

    (
      globalThis.navigator as unknown as { mediaDevices: { getUserMedia: unknown } }
    ).mediaDevices.getUserMedia = () => pendingPromise;

    // User initiates Mic On
    const startPromise = manager.startMicrophone('mic_1');

    // While permission dialog is still pending, user immediately clicks Mic Off
    manager.stopMicrophone();
    assert.equal(manager.isMicActive(), false);

    // Now user grants permission late
    const lateAudioTrack = new MockMediaStreamTrack('audio', 'late_mic_track', 'Late Microphone');
    env.acquiredTracks.push(lateAudioTrack);
    resolvePendingCapture(new MockMediaStream([lateAudioTrack]));

    await startPromise;

    // The late track must immediately be stopped upon resolution
    assert.equal(lateAudioTrack.readyState, 'ended');
    assert.equal(manager.getAudioTrack(), null);
    assert.equal(manager.isMicActive(), false);
    assert.equal(manager.getActiveStream()?.getAudioTracks().length || 0, 0);

    // Restore original getUserMedia
    (
      globalThis.navigator as unknown as { mediaDevices: { getUserMedia: unknown } }
    ).mediaDevices.getUserMedia = originalGetUserMedia;
  });

  // 30. Criterion 7: No separate Release Mic button remains in the studio UI
  it('30. Studio UI validation — no separate Release Mic button remains and single Mic toggle controls lifecycle', () => {
    const studioPagePath = fileURLToPath(
      new URL('../src/app/studio/[streamId]/page.tsx', import.meta.url)
    );
    const studioCode = readFileSync(studioPagePath, 'utf-8');

    // Verify "Release Mic" button does not exist in studio page
    assert.equal(
      studioCode.includes('Release Mic'),
      false,
      'The studio page must not contain any separate "Release Mic" button'
    );
    assert.equal(
      studioCode.includes('releaseMicrophone'),
      false,
      'The studio page should not call releaseMicrophone as a separate action'
    );

    // Verify toggleMicrophone is wired to the single Mic On / Mic Off button
    assert.match(
      studioCode,
      /toggleMicrophone\(\)/,
      'The studio page must wire toggleMicrophone to the mic button'
    );
    assert.match(
      studioCode,
      /micActive \? 'Mic On' : 'Mic Off'/,
      'The mic button label must display Mic On when active and Mic Off when inactive'
    );
  });

  // 31. Studio Unmount: dispose releases all owned microphone tracks and audio resources
  it('31. Studio Unmount — dispose releases all owned microphone tracks and audio resources', async () => {
    await manager.startMicrophone('mic_1');
    const track = manager.getAudioTrack();
    assert.ok(track);
    const audioCtx = env.createdAudioContexts[env.createdAudioContexts.length - 1];
    assert.ok(audioCtx);

    manager.dispose();

    assert.equal(track.readyState, 'ended');
    assert.equal(audioCtx.state, 'closed');
    assert.equal(manager.getAudioTrack(), null);
    assert.equal(manager.isMicActive(), false);
  });
});
