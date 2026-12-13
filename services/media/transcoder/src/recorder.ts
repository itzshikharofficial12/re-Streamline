/**
 * Records the live ladder into object storage (ADR-0007).
 *
 * While a ladder runs, every new segment of every rendition is uploaded to
 * `recordings/<recordingId>/<rendition>/<seq>.ts` and VOD playlists are maintained.
 * When the stream has been gone for `graceMs`, the recording is finalised (playlists get
 * `#EXT-X-ENDLIST`) and reported to the API, which decides whether the broadcast really
 * ended (a reconnect inside the API's grace period keeps the same recording going).
 */

export interface SegmentEntry {
  seq: number;
  duration: number;
  discontinuity: boolean;
}

export interface RecorderApi {
  /** Returns the recording id for the user's current broadcast, or null to retry later. */
  start(username: string): Promise<string | null>;
  complete(
    recordingId: string,
    stats: { durationSeconds: number; sizeBytes: number; renditions: string[] }
  ): Promise<'done' | 'still-live' | 'gone'>;
}

export interface RecorderDeps {
  readPlaylist(username: string, rendition: string): Promise<string | null>;
  readMaster(username: string): Promise<string | null>;
  readSegment(username: string, rendition: string, file: string): Promise<Uint8Array>;
  put(key: string, body: Uint8Array | string, contentType: string): Promise<void>;
  api: RecorderApi;
  now?: () => number;
  log?: (msg: string) => void;
  graceMs?: number;
  playlistEveryMs?: number;
}

interface RenditionState {
  entries: SegmentEntry[];
  seen: Set<string>;
  nextSeq: number;
  pendingDiscontinuity: boolean;
}

interface RecordingState {
  recordingId: string;
  username: string;
  epoch: number;
  renditions: Map<string, RenditionState>;
  bytes: number;
  lastActive: number;
  lastPlaylistUpload: number;
  masterUploaded: boolean;
  nextCompleteAttempt: number;
}

/** Parses `#EXTINF:<duration>,` + segment filename pairs from a media playlist. */
export function parseMediaPlaylist(text: string): { duration: number; file: string }[] {
  const out: { duration: number; file: string }[] = [];
  const lines = text.split('\n').map((l) => l.trim());
  for (let i = 0; i < lines.length; i++) {
    const m = /^#EXTINF:([\d.]+)/.exec(lines[i]);
    if (!m) continue;
    const file = lines.slice(i + 1).find((l) => l && !l.startsWith('#'));
    if (file) out.push({ duration: Number(m[1]), file });
  }
  return out;
}

export const segmentName = (seq: number) => `${String(seq).padStart(6, '0')}.ts`;

/** Builds an HLS media playlist for archived segments (EVENT while recording, VOD when final). */
export function buildVodPlaylist(entries: SegmentEntry[], final: boolean): string {
  const target = Math.max(1, Math.ceil(Math.max(0, ...entries.map((e) => e.duration))));
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${target}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    `#EXT-X-PLAYLIST-TYPE:${final ? 'VOD' : 'EVENT'}`,
    '#EXT-X-INDEPENDENT-SEGMENTS'
  ];
  for (const e of entries) {
    if (e.discontinuity) lines.push('#EXT-X-DISCONTINUITY');
    lines.push(`#EXTINF:${e.duration.toFixed(6)},`, segmentName(e.seq));
  }
  if (final) lines.push('#EXT-X-ENDLIST');
  return `${lines.join('\n')}\n`;
}

export class Recorder {
  private states = new Map<string, RecordingState>();
  private readonly now: () => number;
  private readonly log: (msg: string) => void;
  private readonly graceMs: number;
  private readonly playlistEveryMs: number;
  private readonly deps: RecorderDeps;

  constructor(deps: RecorderDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => Date.now());
    this.log = deps.log ?? (() => undefined);
    this.graceMs = deps.graceMs ?? 20_000;
    this.playlistEveryMs = deps.playlistEveryMs ?? 30_000;
  }

  /** For tests/diagnostics. */
  snapshot() {
    return [...this.states.values()].map((s) => ({
      username: s.username,
      recordingId: s.recordingId,
      segments: Object.fromEntries([...s.renditions].map(([r, st]) => [r, st.entries.length])),
      bytes: s.bytes
    }));
  }

  /**
   * Called on every reconcile tick for each running ladder. `epoch` identifies the FFmpeg
   * process; a new epoch (restart after reconnect) inserts a discontinuity.
   */
  async capture(username: string, renditions: string[], epoch: number): Promise<void> {
    let state = this.states.get(username);
    if (!state || state.epoch !== epoch) {
      const recordingId = await this.deps.api.start(username);
      if (!recordingId) return; // API not ready (e.g. stream not marked live yet); retry next tick
      if (state && state.recordingId !== recordingId) {
        // A new broadcast began before the old one was finalised.
        await this.finalize(state, true);
        state = undefined;
      }
      if (!state) {
        state = {
          recordingId,
          username,
          epoch,
          renditions: new Map(),
          bytes: 0,
          lastActive: this.now(),
          lastPlaylistUpload: 0,
          masterUploaded: false,
          nextCompleteAttempt: 0
        };
        this.states.set(username, state);
        this.log(`[record] ${username}: recording ${recordingId}`);
      } else {
        state.epoch = epoch;
        for (const r of state.renditions.values()) {
          r.seen.clear();
          r.pendingDiscontinuity = r.entries.length > 0;
        }
      }
    }

    for (const name of renditions) {
      let r = state.renditions.get(name);
      if (!r) {
        r = { entries: [], seen: new Set(), nextSeq: 0, pendingDiscontinuity: false };
        state.renditions.set(name, r);
      }
      const text = await this.deps.readPlaylist(username, name);
      if (!text) continue;
      for (const { duration, file } of parseMediaPlaylist(text)) {
        if (r.seen.has(file)) continue;
        let data: Uint8Array;
        try {
          data = await this.deps.readSegment(username, name, file);
        } catch {
          continue; // already rotated away; skip
        }
        const seq = r.nextSeq;
        await this.deps.put(
          `recordings/${state.recordingId}/${name}/${segmentName(seq)}`,
          data,
          'video/mp2t'
        );
        r.entries.push({ seq, duration, discontinuity: r.pendingDiscontinuity });
        r.pendingDiscontinuity = false;
        r.nextSeq += 1;
        r.seen.add(file);
        state.bytes += data.byteLength;
      }
    }

    if (!state.masterUploaded) {
      const master = await this.deps.readMaster(username);
      if (master) {
        await this.deps.put(
          `recordings/${state.recordingId}/master.m3u8`,
          master,
          'application/vnd.apple.mpegurl'
        );
        state.masterUploaded = true;
      }
    }

    state.lastActive = this.now();
    if (this.now() - state.lastPlaylistUpload >= this.playlistEveryMs) {
      await this.uploadPlaylists(state, false);
    }
  }

  /** Finalises recordings whose ladder has been gone for longer than the grace period. */
  async sweep(activeUsernames: Set<string>): Promise<void> {
    for (const state of [...this.states.values()]) {
      if (activeUsernames.has(state.username)) continue;
      if (this.now() - state.lastActive < this.graceMs) continue;
      if (this.now() < state.nextCompleteAttempt) continue;
      await this.finalize(state, false);
    }
  }

  /** Finalise everything (worker shutdown); the API marks them ready once streams end. */
  async flushAll(): Promise<void> {
    for (const state of [...this.states.values()]) await this.uploadPlaylists(state, false);
  }

  private async uploadPlaylists(state: RecordingState, final: boolean): Promise<void> {
    for (const [name, r] of state.renditions) {
      if (r.entries.length === 0) continue;
      await this.deps.put(
        `recordings/${state.recordingId}/${name}/index.m3u8`,
        buildVodPlaylist(r.entries, final),
        'application/vnd.apple.mpegurl'
      );
    }
    state.lastPlaylistUpload = this.now();
  }

  private async finalize(state: RecordingState, force: boolean): Promise<void> {
    await this.uploadPlaylists(state, true);
    const renditions = [...state.renditions]
      .filter(([, r]) => r.entries.length > 0)
      .map(([n]) => n);
    const longest = Math.max(
      0,
      ...[...state.renditions.values()].map((r) => r.entries.reduce((a, e) => a + e.duration, 0))
    );
    const result = await this.deps.api
      .complete(state.recordingId, {
        durationSeconds: Math.round(longest),
        sizeBytes: state.bytes,
        renditions
      })
      .catch(() => 'still-live' as const);
    if (result === 'still-live' && !force) {
      state.nextCompleteAttempt = this.now() + 10_000; // creator may be reconnecting
      return;
    }
    this.states.delete(state.username);
    this.log(`[record] ${state.username}: recording ${state.recordingId} finalised (${result})`);
  }
}
