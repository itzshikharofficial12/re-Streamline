/**
 * Streamline Creator Studio — Browser Media Manager
 *
 * Dedicated, reusable browser media controller managing:
 * - Camera capture and device selection
 * - Microphone audio capture, muting, and device selection
 * - Screen capture via getDisplayMedia with browser-initiated termination detection
 * - Real-time Web Audio API audio-level metering
 * - Safe resource cleanup, lifecycle synchronization, and race-condition prevention
 */

export type PreviewSource = 'none' | 'camera' | 'screen';

export interface DeviceInfo {
  deviceId: string;
  label: string;
  groupId: string;
}

export type MediaErrorType =
  | 'NOT_SUPPORTED'
  | 'PERMISSION_DENIED'
  | 'DEVICE_NOT_FOUND'
  | 'DEVICE_BUSY'
  | 'SCREEN_CANCELLED'
  | 'UNKNOWN';

export interface MediaManagerError {
  type: MediaErrorType;
  message: string;
  deviceKind?: 'video' | 'audio' | 'screen';
  originalError?: unknown;
}

export interface MediaManagerState {
  cameraActive: boolean;
  micActive: boolean;
  micMuted: boolean;
  isScreenSharing: boolean;
  previewSource: PreviewSource;
  cameras: DeviceInfo[];
  microphones: DeviceInfo[];
  selectedCameraId: string | null;
  selectedMicId: string | null;
  audioLevel: number; // 0 to 100
  isLoading: boolean;
  error: MediaManagerError | null;
}

export type MediaStateListener = (
  state: MediaManagerState,
  activeStream: MediaStream | null
) => void;

export function isMediaSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

export function isDisplayMediaSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );
}

export class MediaManager {
  private cameraTrack: MediaStreamTrack | null = null;
  private screenTrack: MediaStreamTrack | null = null;
  private audioTrack: MediaStreamTrack | null = null;

  private activeCameraDeviceId: string | null = null;
  private activeMicDeviceId: string | null = null;

  private cameraAcquisitionId = 0;
  private micAcquisitionId = 0;

  // Active stream currently mapped to preview stage (video only)
  private previewStream: MediaStream | null = null;
  // Combined stream (video + audio) for broadcast publishing
  private activeStream: MediaStream | null = null;

  // Web Audio API components for audio level metering
  private audioContext: AudioContext | null = null;
  private audioAnalyser: AnalyserNode | null = null;
  private audioSourceNode: MediaStreamAudioSourceNode | null = null;
  private meterAnimationFrame: number | null = null;
  private lastMeterNotifyTime = 0;

  private _isDisposed = false;
  private listeners: Set<MediaStateListener> = new Set();
  private deviceChangeListener: (() => void) | null = null;

  public get isDisposed(): boolean {
    return this._isDisposed;
  }

  public reactivate(): void {
    this._isDisposed = false;
    this.setupDeviceChangeListener();
  }

  public state: MediaManagerState = {
    cameraActive: false,
    micActive: false,
    micMuted: false,
    isScreenSharing: false,
    previewSource: 'none',
    cameras: [],
    microphones: [],
    selectedCameraId: null,
    selectedMicId: null,
    audioLevel: 0,
    isLoading: false,
    error: null
  };

  constructor() {
    this.setupDeviceChangeListener();
  }

  // -------------------------------------------------------------
  // Subscription & State Notifications
  // -------------------------------------------------------------
  public subscribe(listener: MediaStateListener): () => void {
    this.listeners.add(listener);
    // Send immediate initial state
    listener(this.getState(), this.activeStream);

    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): MediaManagerState {
    return { ...this.state };
  }

  public getActiveStream(): MediaStream | null {
    return this.activeStream;
  }

  public getPreviewStream(): MediaStream | null {
    return this.previewStream;
  }

  private notify() {
    if (this._isDisposed) return;
    const currentState = this.getState();
    for (const listener of this.listeners) {
      listener(currentState, this.activeStream);
    }
  }

  // -------------------------------------------------------------
  // Device Discovery & Change Listening
  // -------------------------------------------------------------
  private setupDeviceChangeListener() {
    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.addEventListener === 'function'
    ) {
      this.deviceChangeListener = () => {
        if (!this._isDisposed) {
          this.enumerateDevices().catch(() => {});
        }
      };
      navigator.mediaDevices.addEventListener('devicechange', this.deviceChangeListener);
    }
  }

  public async enumerateDevices(): Promise<{
    cameras: DeviceInfo[];
    microphones: DeviceInfo[];
  }> {
    if (!isMediaSupported()) {
      return { cameras: [], microphones: [] };
    }

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras: DeviceInfo[] = [];
      const microphones: DeviceInfo[] = [];

      let camIndex = 1;
      let micIndex = 1;

      for (const device of devices) {
        if (device.kind === 'videoinput') {
          cameras.push({
            deviceId: device.deviceId,
            label: device.label || `Camera ${camIndex++}`,
            groupId: device.groupId
          });
        } else if (device.kind === 'audioinput') {
          microphones.push({
            deviceId: device.deviceId,
            label: device.label || `Microphone ${micIndex++}`,
            groupId: device.groupId
          });
        }
      }

      this.state.cameras = cameras;
      this.state.microphones = microphones;

      // Retain or select active device
      if (
        this.state.selectedCameraId &&
        !cameras.some((c) => c.deviceId === this.state.selectedCameraId)
      ) {
        this.state.selectedCameraId = cameras[0]?.deviceId || null;
      } else if (!this.state.selectedCameraId && cameras.length > 0) {
        this.state.selectedCameraId = cameras[0].deviceId;
      }

      if (
        this.state.selectedMicId &&
        !microphones.some((m) => m.deviceId === this.state.selectedMicId)
      ) {
        this.state.selectedMicId = microphones[0]?.deviceId || null;
      } else if (!this.state.selectedMicId && microphones.length > 0) {
        this.state.selectedMicId = microphones[0].deviceId;
      }

      this.notify();
      return { cameras, microphones };
    } catch {
      return { cameras: this.state.cameras, microphones: this.state.microphones };
    }
  }

  // -------------------------------------------------------------
  // Initial Media Setup (Camera + Mic)
  // -------------------------------------------------------------
  public async initializeMedia(): Promise<void> {
    if (this._isDisposed) {
      this.reactivate();
    }

    if (!isMediaSupported()) {
      this.state.error = {
        type: 'NOT_SUPPORTED',
        message: 'Browser media capture APIs are not supported in this environment.'
      };
      this.notify();
      return;
    }

    this.state.isLoading = true;
    this.state.error = null;
    this.notify();

    let cameraError: unknown = null;
    let micError: unknown = null;

    // 1. Attempt camera acquisition
    try {
      await this.startCamera();
    } catch (err: unknown) {
      cameraError = err;
    }

    // 2. Attempt microphone acquisition independently (does not abort camera if mic fails)
    try {
      await this.startMicrophone();
    } catch (err: unknown) {
      micError = err;
    }

    // 3. Discover full labeled device list once permissions are granted
    try {
      await this.enumerateDevices();
    } catch {
      // Non-fatal device enumeration
    }

    // 4. Handle errors and feedback
    if (cameraError && micError) {
      this.handleMediaError(cameraError, 'video');
      const errState = this.state.error as MediaManagerError | null;
      this.state.error = {
        type: errState?.type || 'UNKNOWN',
        message:
          'Could not access camera or microphone. Please check your browser device permissions and connection.',
        deviceKind: 'video',
        originalError: cameraError
      };
    } else if (cameraError && !micError) {
      // Camera failed but microphone succeeded: allow audio-only fallback with clear camera error
      this.handleMediaError(cameraError, 'video');
    } else if (!cameraError && micError) {
      // Camera succeeded but microphone failed: allow video-only fallback with clear microphone error
      this.handleMediaError(micError, 'audio');
    } else {
      this.state.error = null;
    }

    if (!this._isDisposed) {
      this.state.isLoading = false;
      this.notify();
    }
  }

  // -------------------------------------------------------------
  // Camera Management
  // -------------------------------------------------------------
  public async startCamera(deviceId?: string): Promise<void> {
    if (this._isDisposed) {
      this.reactivate();
    }
    if (!isMediaSupported()) {
      const err = new Error('Media capture not supported');
      err.name = 'NotSupportedError';
      this.handleMediaError(err, 'video');
      throw err;
    }

    const targetDeviceId = deviceId || this.state.selectedCameraId;

    // Guard: Prevent duplicate capture on repeated clicks if already active on the same device
    if (
      this.state.cameraActive &&
      this.cameraTrack &&
      this.cameraTrack.readyState === 'live' &&
      this.activeCameraDeviceId === targetDeviceId
    ) {
      return;
    }

    const currentAcquisitionId = ++this.cameraAcquisitionId;

    const constraints: MediaStreamConstraints = {
      video: targetDeviceId ? { deviceId: { ideal: targetDeviceId } } : true,
      audio: false
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);

      if (this._isDisposed || this.cameraAcquisitionId !== currentAcquisitionId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const newVideoTrack = stream.getVideoTracks()[0];
      if (!newVideoTrack) {
        throw new Error('No video track returned');
      }

      // Stop old camera track if active
      if (this.cameraTrack && this.cameraTrack !== newVideoTrack) {
        this.cameraTrack.onended = null;
        this.cameraTrack.stop();
      }

      this.cameraTrack = newVideoTrack;
      this.activeCameraDeviceId = targetDeviceId || 'default';
      this.cameraTrack.onended = () => {
        if (!this._isDisposed && this.cameraTrack === newVideoTrack) {
          this.stopCamera();
        }
      };

      this.state.cameraActive = true;
      if (targetDeviceId) {
        this.state.selectedCameraId = targetDeviceId;
      }

      // If screen share is not currently active, set preview to camera
      if (!this.state.isScreenSharing) {
        this.state.previewSource = 'camera';
      }

      this.updateActiveStream();
      this.state.error = null;
      this.notify();
    } catch (err: unknown) {
      if (this.cameraAcquisitionId !== currentAcquisitionId) {
        return;
      }
      this.handleMediaError(err, 'video');
      throw err;
    }
  }

  public stopCamera(): void {
    this.cameraAcquisitionId++;

    if (this.cameraTrack) {
      this.cameraTrack.onended = null;
      this.cameraTrack.stop();
      this.cameraTrack = null;
    }
    this.activeCameraDeviceId = null;

    this.state.cameraActive = false;

    if (this.state.previewSource === 'camera') {
      this.state.previewSource = this.state.isScreenSharing ? 'screen' : 'none';
    }

    this.updateActiveStream();
    this.notify();
  }

  public async toggleCamera(): Promise<void> {
    if (this.state.cameraActive) {
      this.stopCamera();
    } else {
      this.state.isLoading = true;
      this.notify();
      try {
        await this.startCamera();
      } finally {
        this.state.isLoading = false;
        this.notify();
      }
    }
  }

  public async selectCamera(deviceId: string): Promise<void> {
    this.state.selectedCameraId = deviceId;
    this.notify();

    if (this.state.cameraActive) {
      this.state.isLoading = true;
      this.notify();
      try {
        await this.startCamera(deviceId);
      } finally {
        this.state.isLoading = false;
        this.notify();
      }
    }
  }

  // -------------------------------------------------------------
  // Microphone & Audio Level Meter Management
  // -------------------------------------------------------------
  public async startMicrophone(deviceId?: string): Promise<void> {
    if (this._isDisposed) {
      this.reactivate();
    }
    if (!isMediaSupported()) {
      const err = new Error('Media capture not supported');
      err.name = 'NotSupportedError';
      this.handleMediaError(err, 'audio');
      throw err;
    }

    const targetDeviceId = deviceId || this.state.selectedMicId;

    // Guard: Prevent duplicate capture on repeated clicks if already active on the same device
    if (
      this.state.micActive &&
      this.audioTrack &&
      this.audioTrack.readyState === 'live' &&
      this.activeMicDeviceId === targetDeviceId
    ) {
      return;
    }

    const currentAcquisitionId = ++this.micAcquisitionId;

    const constraints: MediaStreamConstraints = {
      audio: targetDeviceId ? { deviceId: { ideal: targetDeviceId } } : true,
      video: false
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);

      if (this._isDisposed || this.micAcquisitionId !== currentAcquisitionId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const newAudioTrack = stream.getAudioTracks()[0];
      if (!newAudioTrack) {
        throw new Error('No audio track returned');
      }

      // Stop old audio track if active
      if (this.audioTrack && this.audioTrack !== newAudioTrack) {
        this.audioTrack.onended = null;
        this.audioTrack.stop();
      }

      this.audioTrack = newAudioTrack;
      this.activeMicDeviceId = targetDeviceId || 'default';
      this.audioTrack.onended = () => {
        if (!this._isDisposed && this.audioTrack === newAudioTrack) {
          this.stopMicrophone();
        }
      };

      // Preserve mute state
      this.audioTrack.enabled = !this.state.micMuted;

      this.state.micActive = true;
      if (targetDeviceId) {
        this.state.selectedMicId = targetDeviceId;
      }

      // Setup Web Audio API volume level meter
      this.setupAudioMeter(newAudioTrack);

      this.updateActiveStream();
      this.state.error = null;
      this.notify();
    } catch (err: unknown) {
      if (this.micAcquisitionId !== currentAcquisitionId) {
        return;
      }
      this.handleMediaError(err, 'audio');
      throw err;
    }
  }

  public stopMicrophone(): void {
    this.micAcquisitionId++;

    if (this.audioTrack) {
      this.audioTrack.onended = null;
      this.audioTrack.stop();
      this.audioTrack = null;
    }
    this.activeMicDeviceId = null;

    this.cleanupAudioMeter();
    this.state.micActive = false;
    this.state.micMuted = false;
    this.state.audioLevel = 0;

    this.updateActiveStream();
    this.notify();
  }

  /**
   * Explicitly release microphone hardware device owned by the studio.
   * Stops the live audio track, releases Web Audio resources, detaches from stream, and resets UI state.
   */
  public releaseMicrophone(): void {
    this.stopMicrophone();
  }

  public async toggleMicrophone(): Promise<void> {
    if (this.state.micActive) {
      this.stopMicrophone();
    } else {
      this.state.isLoading = true;
      this.notify();
      try {
        await this.startMicrophone();
      } finally {
        this.state.isLoading = false;
        this.notify();
      }
    }
  }

  public isMicMuted(): boolean {
    return this.state.micMuted;
  }

  public isMicActive(): boolean {
    return this.state.micActive;
  }

  public getAudioTrack(): MediaStreamTrack | null {
    return this.audioTrack;
  }

  public getVideoTrack(): MediaStreamTrack | null {
    return this.cameraTrack;
  }

  public setMicMuted(muted: boolean): boolean {
    if (!this.audioTrack) {
      return this.state.micMuted;
    }

    this.state.micMuted = muted;
    this.audioTrack.enabled = !muted;

    if (this.state.micMuted) {
      this.state.audioLevel = 0;
    }

    this.notify();
    return this.state.micMuted;
  }

  public toggleMicMute(): boolean {
    if (!this.audioTrack) {
      return this.state.micMuted;
    }

    this.state.micMuted = !this.state.micMuted;
    this.audioTrack.enabled = !this.state.micMuted;

    if (this.state.micMuted) {
      this.state.audioLevel = 0;
    }

    this.notify();
    return this.state.micMuted;
  }

  public async selectMicrophone(deviceId: string): Promise<void> {
    this.state.selectedMicId = deviceId;
    this.notify();

    if (this.state.micActive) {
      this.state.isLoading = true;
      this.notify();
      try {
        await this.startMicrophone(deviceId);
      } finally {
        this.state.isLoading = false;
        this.notify();
      }
    }
  }

  // -------------------------------------------------------------
  // Web Audio API Audio Level Metering
  // -------------------------------------------------------------
  private setupAudioMeter(track: MediaStreamTrack) {
    this.cleanupAudioMeter();
    if (typeof window === 'undefined') return;

    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextClass) return;

    try {
      const audioCtx = new AudioContextClass();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }

      const stream = new MediaStream([track]);
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.4;
      source.connect(analyser);

      this.audioContext = audioCtx;
      this.audioAnalyser = analyser;
      this.audioSourceNode = source;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateMeter = () => {
        if (this.isDisposed || !this.audioAnalyser || !this.state.micActive) {
          if (this.state.audioLevel !== 0) {
            this.state.audioLevel = 0;
            this.notify();
          }
          return;
        }

        if (this.state.micMuted) {
          if (this.state.audioLevel !== 0) {
            this.state.audioLevel = 0;
            this.notify();
          }
          this.meterAnimationFrame = requestAnimationFrame(updateMeter);
          return;
        }

        this.audioAnalyser.getByteFrequencyData(dataArray);

        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length;
        // Scale level to 0-100% with speech boost
        const level = Math.min(100, Math.round((avg / 128) * 100));

        const now = Date.now();
        if (level !== this.state.audioLevel) {
          this.state.audioLevel = level;
          // Notify immediately when dropping to 0, or throttle updates to at most ~12Hz (80ms)
          if (level === 0 || now - this.lastMeterNotifyTime >= 80) {
            this.lastMeterNotifyTime = now;
            this.notify();
          }
        }

        this.meterAnimationFrame = requestAnimationFrame(updateMeter);
      };

      this.meterAnimationFrame = requestAnimationFrame(updateMeter);
    } catch {
      // Audio meter degradation is non-fatal
    }
  }

  private cleanupAudioMeter() {
    if (this.meterAnimationFrame !== null) {
      cancelAnimationFrame(this.meterAnimationFrame);
      this.meterAnimationFrame = null;
    }

    if (this.audioSourceNode) {
      try {
        this.audioSourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.audioSourceNode = null;
    }

    if (this.audioAnalyser) {
      try {
        this.audioAnalyser.disconnect();
      } catch {
        // Ignore
      }
      this.audioAnalyser = null;
    }

    if (this.audioContext) {
      try {
        this.audioContext.close().catch(() => {});
      } catch {
        // Ignore
      }
      this.audioContext = null;
    }
  }

  // -------------------------------------------------------------
  // Screen Sharing Management
  // -------------------------------------------------------------
  public async startScreenShare(): Promise<void> {
    if (this._isDisposed) {
      this.reactivate();
    }

    if (this.state.isScreenSharing && this.screenTrack && this.screenTrack.readyState === 'live') {
      return;
    }

    if (!isDisplayMediaSupported()) {
      this.state.error = {
        type: 'NOT_SUPPORTED',
        message: 'Screen sharing is not supported by your current browser.'
      };
      this.notify();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false
      });

      if (this._isDisposed) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const newScreenTrack = stream.getVideoTracks()[0];
      if (!newScreenTrack) {
        throw new Error('No screen video track captured');
      }

      // Stop previous screen track if any
      if (this.screenTrack) {
        this.screenTrack.onended = null;
        this.screenTrack.stop();
      }

      this.screenTrack = newScreenTrack;
      this.state.isScreenSharing = true;
      this.state.previewSource = 'screen';

      // Detect native browser "Stop sharing" event
      this.screenTrack.onended = () => {
        this.handleScreenShareEnded();
      };

      this.updateActiveStream();
      this.state.error = null;
      this.notify();
    } catch (err: unknown) {
      const errorName = err instanceof Error ? err.name : '';
      if (errorName === 'NotAllowedError' || errorName === 'AbortError') {
        // User cancelled screen picker dialog; do not trigger fatal error
        return;
      }
      this.handleMediaError(err, 'screen');
    }
  }

  public stopScreenShare(): void {
    if (this.screenTrack) {
      this.screenTrack.onended = null;
      this.screenTrack.stop();
      this.screenTrack = null;
    }

    this.state.isScreenSharing = false;

    // Restore camera preview if camera track is still active
    if (this.state.cameraActive && this.cameraTrack) {
      this.state.previewSource = 'camera';
    } else {
      this.state.previewSource = 'none';
    }

    this.updateActiveStream();
    this.notify();
  }

  public handleScreenShareEnded(): void {
    if (this.isDisposed) return;

    if (this.screenTrack) {
      this.screenTrack.onended = null;
      this.screenTrack = null;
    }

    this.state.isScreenSharing = false;

    // Restore camera preview if camera track is active
    if (this.state.cameraActive && this.cameraTrack) {
      this.state.previewSource = 'camera';
    } else {
      this.state.previewSource = 'none';
    }

    this.updateActiveStream();
    this.notify();
  }

  // -------------------------------------------------------------
  // Preview Source Switching (Camera <-> Screen)
  // -------------------------------------------------------------
  public switchPreviewSource(source: PreviewSource): void {
    if (source === 'camera' && !this.state.cameraActive) return;
    if (source === 'screen' && !this.state.isScreenSharing) return;

    this.state.previewSource = source;
    this.updateActiveStream();
    this.notify();
  }

  // -------------------------------------------------------------
  // Active & Preview Stream Composition
  // -------------------------------------------------------------
  private updatePreviewStream(): void {
    let targetVideoTrack: MediaStreamTrack | null = null;
    if (
      this.state.previewSource === 'camera' &&
      this.cameraTrack &&
      this.cameraTrack.readyState === 'live'
    ) {
      targetVideoTrack = this.cameraTrack;
    } else if (
      this.state.previewSource === 'screen' &&
      this.screenTrack &&
      this.screenTrack.readyState === 'live'
    ) {
      targetVideoTrack = this.screenTrack;
    }

    if (!targetVideoTrack) {
      this.previewStream = null;
      return;
    }

    if (typeof MediaStream === 'undefined') return;

    if (!this.previewStream) {
      this.previewStream = new MediaStream([targetVideoTrack]);
    } else {
      const existingTracks = this.previewStream.getVideoTracks();
      if (existingTracks.length !== 1 || existingTracks[0] !== targetVideoTrack) {
        existingTracks.forEach((t) => this.previewStream?.removeTrack(t));
        this.previewStream.addTrack(targetVideoTrack);
      }
    }
  }

  private updateActiveStream(): void {
    this.updatePreviewStream();

    const tracks: MediaStreamTrack[] = [];

    if (
      this.state.previewSource === 'screen' &&
      this.screenTrack &&
      this.screenTrack.readyState === 'live'
    ) {
      tracks.push(this.screenTrack);
    } else if (
      this.state.previewSource === 'camera' &&
      this.cameraTrack &&
      this.cameraTrack.readyState === 'live'
    ) {
      tracks.push(this.cameraTrack);
    }

    if (this.audioTrack && this.audioTrack.readyState === 'live') {
      tracks.push(this.audioTrack);
    }

    if (tracks.length === 0 || typeof MediaStream === 'undefined') {
      this.activeStream = null;
      return;
    }

    if (!this.activeStream) {
      this.activeStream = new MediaStream(tracks);
    } else {
      const currentTracks = this.activeStream.getTracks();
      const hasSameTracks =
        currentTracks.length === tracks.length && tracks.every((t) => currentTracks.includes(t));

      if (!hasSameTracks) {
        currentTracks.forEach((t) => this.activeStream?.removeTrack(t));
        tracks.forEach((t) => this.activeStream?.addTrack(t));
      }
    }
  }

  // -------------------------------------------------------------
  // Error Classification & Handling
  // -------------------------------------------------------------
  private handleMediaError(err: unknown, deviceKind: 'video' | 'audio' | 'screen') {
    const errorName = err instanceof Error ? err.name : '';
    const rawMessage = err instanceof Error ? err.message : String(err);

    let type: MediaErrorType = 'UNKNOWN';
    let message = 'An error occurred while accessing your media device.';

    if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError') {
      type = 'PERMISSION_DENIED';
      message =
        deviceKind === 'screen'
          ? 'Screen sharing permission was denied.'
          : 'Permission to access your camera or microphone was denied. Please allow access in your browser settings.';
    } else if (errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError') {
      type = 'DEVICE_NOT_FOUND';
      message = `No ${deviceKind === 'video' ? 'camera' : 'microphone'} was detected on your system.`;
    } else if (errorName === 'NotReadableError' || errorName === 'TrackStartError') {
      type = 'DEVICE_BUSY';
      message = `Your ${deviceKind === 'video' ? 'camera' : 'microphone'} is currently in use by another application.`;
    } else if (errorName === 'OverconstrainedError') {
      type = 'DEVICE_NOT_FOUND';
      message = `The requested ${deviceKind === 'video' ? 'camera' : 'microphone'} settings are not supported by your device.`;
    } else if (errorName === 'NotSupportedError') {
      type = 'NOT_SUPPORTED';
      message = 'The requested media format or device is not supported.';
    } else {
      message = rawMessage || message;
    }

    this.state.error = {
      type,
      message,
      deviceKind,
      originalError: err
    };
    this.notify();
  }

  public clearError(): void {
    this.state.error = null;
    this.notify();
  }

  // -------------------------------------------------------------
  // Safe Lifecycle Teardown & Disposal
  // -------------------------------------------------------------
  public dispose(): void {
    if (this._isDisposed) return;
    this._isDisposed = true;

    // 1. Remove device listener
    if (
      this.deviceChangeListener &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.removeEventListener === 'function'
    ) {
      navigator.mediaDevices.removeEventListener('devicechange', this.deviceChangeListener);
      this.deviceChangeListener = null;
    }

    // 2. Stop all hardware tracks
    if (this.cameraTrack) {
      this.cameraTrack.onended = null;
      this.cameraTrack.stop();
      this.cameraTrack = null;
    }

    if (this.screenTrack) {
      this.screenTrack.onended = null;
      this.screenTrack.stop();
      this.screenTrack = null;
    }

    if (this.audioTrack) {
      this.audioTrack.onended = null;
      this.audioTrack.stop();
      this.audioTrack = null;
    }

    // 3. Close audio meter
    this.cleanupAudioMeter();

    this.activeCameraDeviceId = null;
    this.activeMicDeviceId = null;

    // 4. Reset stream and state
    this.previewStream = null;
    this.activeStream = null;
    this.state = {
      cameraActive: false,
      micActive: false,
      micMuted: false,
      isScreenSharing: false,
      previewSource: 'none',
      cameras: [],
      microphones: [],
      selectedCameraId: null,
      selectedMicId: null,
      audioLevel: 0,
      isLoading: false,
      error: null
    };

    // 5. Notify one final time and clear all listeners
    for (const listener of this.listeners) {
      try {
        listener(this.getState(), null);
      } catch {
        // Ignore
      }
    }
    this.listeners.clear();
  }
}
