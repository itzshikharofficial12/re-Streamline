import type { Rendition } from './ladder.ts';
import { pickRenditions, usernameFromPath } from './ladder.ts';
import type { SourceInfo } from './probe.ts';

/** What the API needs to know to switch viewers onto the ladder. */
export interface LadderState {
  renditions: { name: string; height: number }[];
  startedAt: string;
}

export interface RunningProcess {
  /** Resolves when the process exits. */
  exited: Promise<number | null>;
  stop: () => void;
}

export interface WorkerDeps {
  listPaths: () => Promise<{ name: string; ready: boolean }[]>;
  probe: (username: string) => Promise<SourceInfo>;
  spawnLadder: (
    username: string,
    renditions: Rendition[],
    hasAudio: boolean,
    sourceFps?: number | null
  ) => RunningProcess;
  /** True once every rendition playlist has enough segments to be played. */
  isPlayable: (username: string, renditions: Rendition[]) => Promise<boolean>;
  prepareDir: (username: string) => Promise<void>;
  removeDir: (username: string) => Promise<void>;
  publishState: (username: string, state: LadderState) => Promise<void>;
  clearState: (username: string) => Promise<void>;
  maxJobs: number;
  now?: () => number;
  log?: (msg: string) => void;
  /** Delay before deleting a stopped stream's files (lets in-flight requests finish). */
  cleanupDelayMs?: number;
  /** Called every tick for each running ladder (recording hook). `epoch` = FFmpeg process. */
  onRunning?: (username: string, renditions: Rendition[], epoch: number) => Promise<void>;
  /** Called every tick with the usernames that currently have a running ladder. */
  onSweep?: (running: Set<string>) => Promise<void>;
}

interface Job {
  username: string;
  phase: 'starting' | 'running';
  renditions: Rendition[];
  proc: RunningProcess | null;
  stopping: boolean;
  startedAt: number;
}

interface Backoff {
  failures: number;
  retryAt: number;
}

export interface Worker {
  reconcile: () => Promise<void>;
  stopAll: () => Promise<void>;
  /** For tests/diagnostics. */
  snapshot: () => { username: string; phase: Job['phase'] }[];
}

/**
 * Keeps one FFmpeg ladder running per live stream:
 *  - starts a ladder when MediaMTX reports a ready `live/<username>` path (up to maxJobs)
 *  - stops it when the path goes away
 *  - restarts crashed ladders with exponential backoff (2s, 4s, ... max 30s)
 *  - publishes "ladder ready" state (renditions) once playlists are playable
 */
export function createWorker(deps: WorkerDeps): Worker {
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? (() => undefined);
  const cleanupDelayMs = deps.cleanupDelayMs ?? 15000;
  const jobs = new Map<string, Job>();
  const backoff = new Map<string, Backoff>();

  const scheduleCleanup = (username: string) => {
    const t = setTimeout(() => {
      if (!jobs.has(username)) void deps.removeDir(username).catch(() => undefined);
    }, cleanupDelayMs);
    t.unref?.();
  };

  const stopJob = async (job: Job, reason: string) => {
    job.stopping = true;
    jobs.delete(job.username);
    job.proc?.stop();
    await deps.clearState(job.username).catch(() => undefined);
    scheduleCleanup(job.username);
    log(`[ladder] ${job.username}: stopped (${reason})`);
  };

  const onExit = async (job: Job, code: number | null) => {
    if (job.stopping) return;
    // Record the backoff before any await so a concurrent reconcile cannot restart immediately.
    const failures = (backoff.get(job.username)?.failures ?? 0) + 1;
    const delay = Math.min(30000, 2000 * 2 ** (failures - 1));
    backoff.set(job.username, { failures, retryAt: now() + delay });
    jobs.delete(job.username);
    log(`[ladder] ${job.username}: ffmpeg exited (code ${code}); retry in ${delay / 1000}s`);
    await deps.clearState(job.username).catch(() => undefined);
  };

  const startJob = async (username: string) => {
    const job: Job = {
      username,
      phase: 'starting',
      renditions: [],
      proc: null,
      stopping: false,
      startedAt: now()
    };
    jobs.set(username, job);
    try {
      const info = await deps.probe(username);
      if (job.stopping) return;
      if (!info.hasVideo) throw new Error('source has no video track');
      job.renditions = pickRenditions(info.height);
      await deps.prepareDir(username);
      if (job.stopping) return;
      const proc = deps.spawnLadder(username, job.renditions, info.hasAudio, info.frameRate);
      job.proc = proc;
      job.phase = 'running';
      log(
        `[ladder] ${username}: started ${job.renditions.map((r) => r.name).join('/')} (source ${info.height ?? '?'}p @ ${info.frameRate ?? '?'} fps, audio ${info.hasAudio})`
      );
      void proc.exited.then((code) => onExit(job, code));
    } catch (err) {
      if (job.stopping) return;
      log(`[ladder] ${username}: failed to start: ${err instanceof Error ? err.message : err}`);
      await onExit(job, null);
    }
  };

  const reconcile = async () => {
    const paths = await deps.listPaths();
    const ready = new Set<string>();
    for (const p of paths) {
      const u = p.ready ? usernameFromPath(p.name) : null;
      if (u) ready.add(u);
    }

    for (const job of [...jobs.values()]) {
      if (!ready.has(job.username)) await stopJob(job, 'stream went offline');
    }
    for (const u of [...backoff.keys()]) {
      if (!ready.has(u)) {
        // FFmpeg already exited (e.g. the source ended first); clean up its files too.
        backoff.delete(u); // fresh start next time the creator goes live
        scheduleCleanup(u);
      }
    }

    for (const u of ready) {
      if (jobs.has(u)) continue;
      if (jobs.size >= deps.maxJobs) break;
      const b = backoff.get(u);
      if (b && now() < b.retryAt) continue;
      void startJob(u);
    }

    for (const job of jobs.values()) {
      if (job.phase !== 'running') continue;
      if (await deps.isPlayable(job.username, job.renditions)) {
        backoff.delete(job.username); // healthy again
        await deps
          .publishState(job.username, {
            renditions: job.renditions.map((r) => ({ name: r.name, height: r.height })),
            startedAt: new Date(job.startedAt).toISOString()
          })
          .catch(() => undefined);
      }
      if (deps.onRunning) {
        await deps
          .onRunning(job.username, job.renditions, job.startedAt)
          .catch((err) =>
            log(`[record] ${job.username}: ${err instanceof Error ? err.message : err}`)
          );
      }
    }
    if (deps.onSweep) {
      const running = new Set(
        [...jobs.values()].filter((j) => j.phase === 'running').map((j) => j.username)
      );
      await deps.onSweep(running).catch((err) => log(`[record] sweep failed: ${err}`));
    }
  };

  const stopAll = async () => {
    for (const job of [...jobs.values()]) await stopJob(job, 'worker shutting down');
  };

  const snapshot = () => [...jobs.values()].map((j) => ({ username: j.username, phase: j.phase }));

  return { reconcile, stopAll, snapshot };
}
