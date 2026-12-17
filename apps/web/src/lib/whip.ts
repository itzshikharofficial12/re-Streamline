/**
 * Minimal WHIP (WebRTC-HTTP Ingestion Protocol, RFC 9725) publisher used by the
 * browser Creator Studio to send camera/microphone media to MediaMTX.
 *
 * Signalling is a single HTTP exchange: POST our SDP offer, receive the SDP answer.
 * After that, media flows over SRTP directly to the media server.
 */

export type PublisherState = 'idle' | 'connecting' | 'connected' | 'failed' | 'closed';

export interface PublisherStats {
  bitrateKbps: number | null;
  fps: number | null;
  width: number | null;
  height: number | null;
  packetsLost: number | null;
  /** Fraction (0-1) of packets the server reported lost, if known. */
  lossRate: number | null;
}

const PREFERRED_VIDEO = 'video/h264'; // HLS delivery needs H.264 (VP8 cannot be packaged)

/** Upper bound for the outgoing camera bitrate. */
const MAX_VIDEO_BITRATE = 2_500_000;
/** How often the watchdog samples outgoing video, and how long encoding may stall. */
const WATCHDOG_INTERVAL_MS = 2000;
const VIDEO_STALL_MS = 8000;

function preferH264(transceiver: RTCRtpTransceiver): void {
  const caps =
    typeof RTCRtpSender !== 'undefined' && RTCRtpSender.getCapabilities
      ? RTCRtpSender.getCapabilities('video')
      : null;
  if (!caps || typeof transceiver.setCodecPreferences !== 'function') return;
  const h264 = caps.codecs.filter((c) => c.mimeType.toLowerCase() === PREFERRED_VIDEO);
  if (h264.length === 0) return;
  // Prefer packetization-mode=1 profiles first, then keep the others as fallbacks.
  h264.sort(
    (a, b) =>
      Number(/packetization-mode=1/.test(b.sdpFmtpLine ?? '')) -
      Number(/packetization-mode=1/.test(a.sdpFmtpLine ?? ''))
  );
  const rest = caps.codecs.filter((c) => c.mimeType.toLowerCase() !== PREFERRED_VIDEO);
  transceiver.setCodecPreferences([...h264, ...rest]);
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check);
      clearTimeout(timer);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') done();
    };
    const timer = setTimeout(done, timeoutMs);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

/**
 * Caps the bitrate and asks the encoder to keep the camera's resolution when bandwidth or CPU
 * is short (lowering frame rate/quality instead). Browsers default to shrinking the picture,
 * which sent 180p to the media server; the transcoder never upscales, so viewers got 180p.
 */
async function configureVideoSender(sender: RTCRtpSender): Promise<void> {
  const params = sender.getParameters();
  params.encodings = [{ ...(params.encodings?.[0] ?? {}), maxBitrate: MAX_VIDEO_BITRATE }];
  try {
    await sender.setParameters({ ...params, degradationPreference: 'maintain-resolution' });
  } catch {
    // Browsers without degradationPreference support: keep the bitrate cap at least.
    await sender.setParameters(params).catch(() => undefined);
  }
}

export class WhipPublisher {
  private pc: RTCPeerConnection | null = null;
  private resourceUrl: string | null = null;
  private token = '';
  private lastSample: { bytes: number; at: number } | null = null;

  private watchdog: ReturnType<typeof setInterval> | null = null;

  /**
   * @param onState connection state changes.
   * @param onVideoStall called when the browser stops producing video while connected; the
   *   publisher then reports `failed` so the caller's reconnect logic restarts the broadcast.
   */
  constructor(
    private readonly onState: (state: PublisherState) => void = () => undefined,
    private readonly onVideoStall: () => void = () => undefined
  ) {}

  async start(stream: MediaStream, whipUrl: string, token: string): Promise<void> {
    await this.stop();
    this.token = token;
    this.onState('connecting');

    const pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle' });
    this.pc = pc;
    let disconnectTimer: ReturnType<typeof setTimeout> | null = null;
    pc.addEventListener('connectionstatechange', () => {
      if (this.pc !== pc) return;
      const s = pc.connectionState;
      if (disconnectTimer) clearTimeout(disconnectTimer);
      disconnectTimer = null;
      if (s === 'connected') this.onState('connected');
      else if (s === 'failed') this.onState('failed');
      else if (s === 'closed') this.onState('closed');
      else if (s === 'disconnected') {
        // 'disconnected' can recover on its own; treat it as failed if it lasts.
        disconnectTimer = setTimeout(() => {
          if (this.pc === pc && pc.connectionState === 'disconnected') this.onState('failed');
        }, 5000);
      }
    });

    for (const track of stream.getTracks()) {
      const transceiver = pc.addTransceiver(track, { direction: 'sendonly', streams: [stream] });
      if (track.kind === 'video') {
        preferH264(transceiver);
        await configureVideoSender(transceiver.sender);
      }
    }

    await pc.setLocalDescription(await pc.createOffer());
    await waitForIceGathering(pc, 2000);

    const res = await fetch(whipUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${token}` },
      body: pc.localDescription?.sdp ?? ''
    });
    if (!res.ok) {
      this.onState('failed');
      pc.close();
      this.pc = null;
      throw new Error(
        res.status === 401
          ? 'The media server rejected this broadcast (not authorised).'
          : `The media server returned ${res.status}.`
      );
    }
    const location = res.headers.get('Location');
    this.resourceUrl = location ? new URL(location, whipUrl).toString() : null;
    await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
    this.startWatchdog(pc, stream);
  }

  /**
   * Watches that the browser keeps encoding video while connected. If the camera or the
   * encoder stalls (no new frames for VIDEO_STALL_MS), the media server would receive no
   * video and viewers would see nothing, so report `failed` and let the caller reconnect.
   * A camera the creator switched off (track disabled) is not a stall.
   */
  private startWatchdog(pc: RTCPeerConnection, stream: MediaStream): void {
    this.stopWatchdog();
    let lastFrames = -1;
    let lastProgress = Date.now();
    this.watchdog = setInterval(() => {
      void (async () => {
        if (this.pc !== pc) return this.stopWatchdog();
        const video = stream.getVideoTracks()[0];
        if (
          pc.connectionState !== 'connected' ||
          !video ||
          !video.enabled ||
          video.readyState !== 'live'
        ) {
          lastProgress = Date.now();
          return;
        }
        let frames = 0;
        (await pc.getStats()).forEach((r) => {
          if (
            r.type === 'outbound-rtp' &&
            r.kind === 'video' &&
            typeof r.framesEncoded === 'number'
          ) {
            frames = Math.max(frames, r.framesEncoded);
          }
        });
        if (frames > lastFrames) {
          lastFrames = frames;
          lastProgress = Date.now();
          return;
        }
        if (Date.now() - lastProgress >= VIDEO_STALL_MS && this.pc === pc) {
          // Close the stalled connection now: if no reconnect follows (the stream ended in
          // the meantime), it must not keep publishing audio-only to the media server.
          this.stopWatchdog();
          this.pc = null;
          pc.close();
          this.onVideoStall();
          this.onState('failed');
        }
      })();
    }, WATCHDOG_INTERVAL_MS);
  }

  private stopWatchdog(): void {
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
  }

  /** Outgoing video statistics, computed from RTCPeerConnection.getStats(). */
  async stats(): Promise<PublisherStats | null> {
    const pc = this.pc;
    if (!pc) return null;
    const report = await pc.getStats();
    const out: PublisherStats = {
      bitrateKbps: null,
      fps: null,
      width: null,
      height: null,
      packetsLost: null,
      lossRate: null
    };
    report.forEach((r) => {
      if (r.type === 'outbound-rtp' && r.kind === 'video') {
        const now = r.timestamp as number;
        const bytes = r.bytesSent as number;
        if (this.lastSample && now > this.lastSample.at) {
          out.bitrateKbps = Math.round(
            ((bytes - this.lastSample.bytes) * 8) / (now - this.lastSample.at)
          );
        }
        this.lastSample = { bytes, at: now };
        out.fps = typeof r.framesPerSecond === 'number' ? r.framesPerSecond : null;
        out.width = typeof r.frameWidth === 'number' ? r.frameWidth : null;
        out.height = typeof r.frameHeight === 'number' ? r.frameHeight : null;
      }
      if (r.type === 'remote-inbound-rtp' && r.kind === 'video') {
        out.packetsLost = typeof r.packetsLost === 'number' ? r.packetsLost : null;
        out.lossRate = typeof r.fractionLost === 'number' ? r.fractionLost : null;
      }
    });
    return out;
  }

  /** Stops sending and tells the media server to release the session. */
  async stop(): Promise<void> {
    const pc = this.pc;
    const resource = this.resourceUrl;
    this.pc = null;
    this.resourceUrl = null;
    this.lastSample = null;
    this.stopWatchdog();
    if (pc) {
      pc.close();
      this.onState('closed');
    }
    if (resource) {
      await fetch(resource, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${this.token}` }
      }).catch(() => undefined);
    }
  }
}
