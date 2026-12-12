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

export class WhipPublisher {
  private pc: RTCPeerConnection | null = null;
  private resourceUrl: string | null = null;
  private token = '';
  private lastSample: { bytes: number; at: number } | null = null;

  constructor(private readonly onState: (state: PublisherState) => void = () => undefined) {}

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
        const params = transceiver.sender.getParameters();
        params.encodings = [{ ...(params.encodings?.[0] ?? {}), maxBitrate: 2_500_000 }];
        await transceiver.sender.setParameters(params).catch(() => undefined);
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
