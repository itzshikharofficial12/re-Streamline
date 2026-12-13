import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import { parseMediaPlaylist } from './recorder.ts';

export interface ThumbnailDeps {
  ffmpegPath: string;
  /** Lowest-quality rendition playlist text for a live ladder (cheapest to decode). */
  readPlaylist: (username: string, rendition: string) => Promise<string | null>;
  segmentPath: (username: string, rendition: string, file: string) => string;
  put: (key: string, body: Uint8Array, contentType: string) => Promise<void>;
  /** HLS_SIGNING_SECRET, shared with the API. */
  secret: string;
  log?: (msg: string) => void;
}

/**
 * Object key of a channel's live thumbnail: includes an HMAC so the URL cannot be guessed
 * from the username (private streams). Must match apps/api/src/lib/mediaSign.ts.
 */
export function liveThumbnailKey(secret: string, username: string): string {
  const mac = crypto
    .createHmac('sha256', secret)
    .update(`thumb:${username}`)
    .digest('hex')
    .slice(0, 20);
  return `thumbnails/live-${username}-${mac}.jpg`;
}

/** Decodes one frame of a segment into a 640px-wide JPEG. */
export function grabFrame(ffmpegPath: string, segmentFile: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    execFile(
      ffmpegPath,
      [
        '-v',
        'error',
        '-i',
        segmentFile,
        '-frames:v',
        '1',
        '-vf',
        'scale=640:-2',
        '-q:v',
        '5',
        '-f',
        'image2',
        '-c:v',
        'mjpeg',
        'pipe:1'
      ],
      { encoding: 'buffer', timeout: 10_000, maxBuffer: 5 * 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(new Uint8Array(stdout)))
    );
  });
}

/**
 * Refreshes the live thumbnail (`liveThumbnailKey`) for every live ladder, and stores one cover image
 * per recording (`thumbnails/rec-<recordingId>.jpg`) the first time a frame is available.
 */
export class ThumbnailMaker {
  private readonly deps: ThumbnailDeps;
  private readonly recordingCovers = new Set<string>();

  constructor(deps: ThumbnailDeps) {
    this.deps = deps;
  }

  async refresh(
    live: { username: string; rendition: string; recordingId?: string }[]
  ): Promise<void> {
    for (const { username, rendition, recordingId } of live) {
      try {
        const text = await this.deps.readPlaylist(username, rendition);
        const latest = text ? parseMediaPlaylist(text).at(-1) : undefined;
        if (!latest) continue;
        const jpeg = await grabFrame(
          this.deps.ffmpegPath,
          this.deps.segmentPath(username, rendition, latest.file)
        );
        if (jpeg.byteLength < 100) continue;
        await this.deps.put(liveThumbnailKey(this.deps.secret, username), jpeg, 'image/jpeg');
        if (recordingId && !this.recordingCovers.has(recordingId)) {
          await this.deps.put(`thumbnails/rec-${recordingId}.jpg`, jpeg, 'image/jpeg');
          this.recordingCovers.add(recordingId);
        }
      } catch (err) {
        this.deps.log?.(`[thumb] ${username}: ${err instanceof Error ? err.message : err}`);
      }
    }
  }
}
