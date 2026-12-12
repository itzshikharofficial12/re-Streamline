import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { Redis } from 'ioredis';
import { config } from './config.ts';
import { buildFfmpegArgs, countSegments, type Rendition } from './ladder.ts';
import { probeSource } from './probe.ts';
import { createWorker, type RunningProcess } from './worker.ts';

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);
const dirFor = (username: string) => path.join(config.hlsDir, username);
const inputFor = (username: string) => `${config.rtspUrl}/live/${username}`;
const stateKey = (username: string) => `ladder:${username}`;

const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 1 });
redis.on('error', (err) => log(`[redis] ${err.message}`));

function spawnLadder(username: string, renditions: Rendition[], hasAudio: boolean): RunningProcess {
  const args = buildFfmpegArgs({
    input: inputFor(username),
    outDir: dirFor(username),
    renditions,
    hasAudio,
    segmentSeconds: config.segmentSeconds,
    playlistSize: config.playlistSize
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
  log
});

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

log(
  `[worker] transcoder started (max ${config.maxJobs} ladders, ${config.segmentSeconds}s segments, output ${config.hlsDir})`
);

const shutdown = async (signal: string) => {
  log(`[worker] ${signal} received, stopping`);
  clearInterval(timer);
  await worker.stopAll();
  redis.disconnect();
  setTimeout(() => process.exit(0), 1000).unref();
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
