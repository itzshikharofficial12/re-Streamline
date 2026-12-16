import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createWorker, type LadderState, type RunningProcess } from '../src/worker.ts';

function harness(opts: { maxJobs?: number; height?: number; probeFails?: boolean } = {}) {
  let clock = 0;
  let paths: { name: string; ready: boolean }[] = [];
  const spawned: {
    username: string;
    renditions: string[];
    exit: (code: number) => void;
    stopped: boolean;
  }[] = [];
  const states = new Map<string, LadderState>();
  const playable = new Set<string>();
  const removed: string[] = [];

  const worker = createWorker({
    listPaths: async () => paths,
    probe: async () => {
      if (opts.probeFails) throw new Error('probe failed');
      return { height: opts.height ?? 720, hasVideo: true, hasAudio: true, frameRate: 30 };
    },
    spawnLadder: (username, renditions) => {
      let exit!: (code: number) => void;
      const exited = new Promise<number | null>((r) => (exit = r));
      const entry = { username, renditions: renditions.map((r) => r.name), exit, stopped: false };
      spawned.push(entry);
      const proc: RunningProcess = { exited, stop: () => (entry.stopped = true) };
      return proc;
    },
    isPlayable: async (u) => playable.has(u),
    prepareDir: async () => undefined,
    removeDir: async (u) => void removed.push(u),
    publishState: async (u, s) => void states.set(u, s),
    clearState: async (u) => void states.delete(u),
    maxJobs: opts.maxJobs ?? 4,
    now: () => clock,
    cleanupDelayMs: 0
  });

  const tick = async () => {
    await worker.reconcile();
    await new Promise((r) => setImmediate(r)); // let async job starts settle
    await new Promise((r) => setImmediate(r));
  };
  return {
    worker,
    tick,
    spawned,
    states,
    playable,
    removed,
    setPaths: (p: typeof paths) => (paths = p),
    advance: (ms: number) => (clock += ms)
  };
}

const live = (u: string, ready = true) => ({ name: `live/${u}`, ready });

describe('transcoder worker', () => {
  it('starts one ladder per ready live path and ignores other paths', async () => {
    const h = harness();
    h.setPaths([live('alice'), live('bob', false), { name: 'other/x', ready: true }]);
    await h.tick();
    assert.deepEqual(
      h.spawned.map((s) => s.username),
      ['alice']
    );
    assert.deepEqual(h.spawned[0].renditions, ['720p', '480p', '360p']);
    await h.tick();
    assert.equal(h.spawned.length, 1, 'no duplicate job on the next reconcile');
  });

  it('respects the source height (no upscaling)', async () => {
    const h = harness({ height: 480 });
    h.setPaths([live('alice')]);
    await h.tick();
    assert.deepEqual(h.spawned[0].renditions, ['480p', '360p']);
  });

  it('publishes ladder state only once playlists are playable', async () => {
    const h = harness();
    h.setPaths([live('alice')]);
    await h.tick();
    await h.tick();
    assert.equal(h.states.has('alice'), false);
    h.playable.add('alice');
    await h.tick();
    assert.deepEqual(
      h.states.get('alice')?.renditions.map((r) => r.name),
      ['720p', '480p', '360p']
    );
  });

  it('stops the ladder, clears state and cleans files when the stream goes offline', async () => {
    const h = harness();
    h.setPaths([live('alice')]);
    h.playable.add('alice');
    await h.tick();
    await h.tick();
    assert.ok(h.states.has('alice'));
    h.setPaths([]);
    await h.tick();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(h.spawned[0].stopped, true);
    assert.equal(h.states.has('alice'), false);
    assert.deepEqual(h.removed, ['alice']);
    assert.equal(h.worker.snapshot().length, 0);
  });

  it('restarts a crashed ladder with exponential backoff', async () => {
    const h = harness();
    h.setPaths([live('alice')]);
    await h.tick();
    h.spawned[0].exit(1);
    await h.tick();
    assert.equal(h.spawned.length, 1, 'waits before retrying');
    h.advance(2000);
    await h.tick();
    assert.equal(h.spawned.length, 2, 'retried after 2s');
    h.spawned[1].exit(1);
    await h.tick();
    h.advance(2000);
    await h.tick();
    assert.equal(h.spawned.length, 2, 'second retry waits 4s');
    h.advance(2000);
    await h.tick();
    assert.equal(h.spawned.length, 3);
  });

  it('cleans files when ffmpeg exits before the stream goes offline', async () => {
    const h = harness();
    h.setPaths([live('alice')]);
    await h.tick();
    h.spawned[0].exit(0); // source ended, ffmpeg exits on its own
    await h.tick();
    h.setPaths([]);
    await h.tick();
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(h.removed, ['alice']);
  });

  it('caps concurrent ladders at maxJobs', async () => {
    const h = harness({ maxJobs: 2 });
    h.setPaths([live('aaa'), live('bbb'), live('ccc')]);
    await h.tick();
    assert.equal(h.spawned.length, 2);
    h.setPaths([live('bbb'), live('ccc')]); // aaa ends, frees a slot
    await h.tick();
    await h.tick();
    assert.deepEqual(
      h.worker
        .snapshot()
        .map((s) => s.username)
        .sort(),
      ['bbb', 'ccc']
    );
  });

  it('backs off when probing fails', async () => {
    const h = harness({ probeFails: true });
    h.setPaths([live('alice')]);
    await h.tick();
    assert.equal(h.spawned.length, 0);
    assert.equal(h.worker.snapshot().length, 0);
  });
});
