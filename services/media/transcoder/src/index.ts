import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { Redis } from 'ioredis';
import { config } from './config.ts';
import { buildFfmpegArgs, countSegments, type Rendition } from './ladder.ts';
import { probeSource } from './probe.ts';
import { createWorker, type RunningProcess } from './worker.ts';
import { Recorder, type SavedRecording } from './recorder.ts';
import { createStorage } from './storage.ts';
import { ThumbnailMaker } from './thumbnails.ts';

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);
const dirFor = (username: string) => path.join(config.hlsDir, username);
const inputFor = (username: string) => `${config.rtspUrl}/live/${username}`;
const stateKey = (username: string) => `ladder:${username}`;
const recordingKey = (id: string) => `recording:${id}`;
/** Kept well past the longest broadcast; removed as soon as a recording is finalised. */
const RECORDING_STATE_TTL_S = 3 * 24 * 3600;

const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 1 });
redis.on('error', (err) => log(`[redis] ${err.message}`));

function spawnLadder(
  username: string,
  renditions: Rendition[],
  hasAudio: boolean,
  sourceFps?: number | null
): RunningProcess {
  const args = buildFfmpegArgs({
    input: inputFor(username),
    outDir: dirFor(username),
    renditions,
    hasAudio,
    segmentSeconds: config.segmentSeconds,
    playlistSize: config.playlistSize,
    sourceFps
  });
  const child = spawn(config.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString().split('\n'))
      if (line.trim()) log(`[ffmpeg ${username}] ${line}`);
  });
  const exited = new Promise<number | null>((resolve) => child.on('close', resolve));
  return {
    exited,
    stop: () => {
      child.kill('SIGINT'); // lets FFmpeg finish the playlists cleanly
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    }
  };
}

async function isPlayable(username: string, renditions: Rendition[]): Promise<boolean> {
  try {
    for (const r of renditions) {
      const text = await readFile(path.join(dirFor(username), r.name, 'index.m3u8'), 'utf8');
      if (countSegments(text) < 2) return false;
    }
    await readFile(path.join(dirFor(username), 'master.m3u8'), 'utf8');
    return true;
  } catch {
    return false;
  }
}

async function listPaths() {
  const res = await fetch(`${config.mediaApiUrl}/v3/paths/list?itemsPerPage=1000`, {
    signal: AbortSignal.timeout(3000)
  });
  if (!res.ok) throw new Error(`MediaMTX responded ${res.status}`);
  const data = (await res.json()) as { items: { name: string; ready: boolean }[] };
  return data.items;
}

const storage = createStorage(config.s3);
const internal = (p: string) =>
  `${config.apiUrl}/internal/media${p}?secret=${encodeURIComponent(config.mediaSecret)}`;

const recorder = new Recorder({
  readPlaylist: (username, rendition) =>
    readFile(path.join(dirFor(username), rendition, 'index.m3u8'), 'utf8').catch(() => null),
  readMaster: (username) =>
    readFile(path.join(dirFor(username), 'master.m3u8'), 'utf8').catch(() => null),
  readSegment: async (username, rendition, file) =>
    new Uint8Array(await readFile(path.join(dirFor(username), rendition, path.basename(file)))),
  put: (key, body, contentType) => storage.put(key, body, contentType),
  api: {
    start: async (username) => {
      const res = await fetch(internal('/recordings/start'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username }),
        signal: AbortSignal.timeout(3000)
      }).catch(() => null);
      if (!res?.ok) return null;
      return ((await res.json()) as { data: { recordingId: string } }).data.recordingId;
    },
    complete: async (recordingId, stats) => {
      const res = await fetch(internal(`/recordings/${recordingId}/complete`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stats),
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return 'done';
      if (res.status === 404) return 'gone';
      return 'still-live';
    }
  },
  // Progress survives a transcoder restart, so a resumed recording never overwrites itself.
  store: {
    load: async (id) => {
      const raw = await redis.get(recordingKey(id));
      return raw ? (JSON.parse(raw) as SavedRecording) : null;
    },
    save: async (id, state) => {
      await redis.set(recordingKey(id), JSON.stringify(state), 'EX', RECORDING_STATE_TTL_S);
    },
    remove: async (id) => {
      await redis.del(recordingKey(id));
    }
  },
  log
});

const thumbnails = new ThumbnailMaker({
  ffmpegPath: config.ffmpegPath,
  readPlaylist: (username, rendition) =>
    readFile(path.join(dirFor(username), rendition, 'index.m3u8'), 'utf8').catch(() => null),
  segmentPath: (username, rendition, file) =>
    path.join(dirFor(username), rendition, path.basename(file)),
  put: (key, body, contentType) => storage.put(key, body, contentType),
  secret: config.hlsSigningSecret,
  log
});
/** Latest renditions per running ladder, for thumbnails (filled by onRunning). */
const liveLadders = new Map<string, { rendition: string; seen: number }>();

const worker = createWorker({
  listPaths,
  probe: (username) => probeSource(config.ffprobePath, inputFor(username)),
  spawnLadder,
  isPlayable,
  prepareDir: async (username) => {
    await rm(dirFor(username), { recursive: true, force: true });
    await mkdir(dirFor(username), { recursive: true });
  },
  removeDir: (username) => rm(dirFor(username), { recursive: true, force: true }),
  publishState: async (username, state) => {
    await redis.set(stateKey(username), JSON.stringify(state), 'EX', config.stateTtlSeconds);
  },
  clearState: async (username) => {
    await redis.del(stateKey(username));
  },
  maxJobs: config.maxJobs,
  log,
  ...(config.recordingEnabled
    ? {
        onRunning: (username, renditions, epoch) => {
          liveLadders.set(username, { rendition: renditions.at(-1)!.name, seen: Date.now() });
          return recorder.capture(
            username,
            renditions.map((r) => r.name),
            epoch
          );
        },
        onSweep: (running) => recorder.sweep(running)
      }
    : {})
});

if (config.recordingEnabled) {
  await storage
    .ensureBucket()
    .then(() => log(`[record] recordings enabled (bucket ${config.s3.bucket})`))
    .catch((err) =>
      log(`[record] object storage not ready: ${err instanceof Error ? err.message : err}`)
    );
}

// Start from a clean output directory (stale files from a previous run are useless).
// Remove the contents, not the directory itself: it is usually a volume mount point.
await mkdir(config.hlsDir, { recursive: true });
for (const entry of await readdir(config.hlsDir)) {
  await rm(path.join(config.hlsDir, entry), { recursive: true, force: true });
}

let warned = false;
let running = false;
const timer = setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await worker.reconcile();
    warned = false;
  } catch (err) {
    if (!warned) log(`[worker] reconcile failed: ${err instanceof Error ? err.message : err}`);
    warned = true;
  } finally {
    running = false;
  }
}, config.pollMs);

// Thumbnails every 30 s for ladders seen in the last few seconds.
const thumbTimer = setInterval(() => {
  const now = Date.now();
  const recordings = new Map(recorder.snapshot().map((r) => [r.username, r.recordingId]));
  const live = [...liveLadders]
    .filter(([, v]) => now - v.seen < 10_000)
    .map(([username, v]) => ({
      username,
      rendition: v.rendition,
      recordingId: recordings.get(username)
    }));
  for (const [u, v] of liveLadders) if (now - v.seen > 60_000) liveLadders.delete(u);
  void thumbnails.refresh(live);
}, 30_000);
thumbTimer.unref();

log(
  `[worker] transcoder started (max ${config.maxJobs} ladders, ${config.segmentSeconds}s segments, ${config.playlistSize}-segment live window, output ${config.hlsDir})`
);

const shutdown = async (signal: string) => {
  log(`[worker] ${signal} received, stopping`);
  clearInterval(timer);
  await worker.stopAll();
  await recorder.flushAll().catch(() => undefined);
  redis.disconnect();
  setTimeout(() => process.exit(0), 1000).unref();
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
