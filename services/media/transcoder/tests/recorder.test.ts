import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  Recorder,
  type RecorderDeps,
  type SavedRecording,
  buildVodPlaylist,
  completeRenditions,
  parseMediaPlaylist
} from '../src/recorder.ts';

const playlist = (files: [string, number][]) =>
  ['#EXTM3U', '#EXT-X-TARGETDURATION:2', ...files.flatMap(([f, d]) => [`#EXTINF:${d},`, f])].join(
    '\n'
  );

const MASTERS: Record<string, string> = {
  '720p': 'BANDWIDTH=3220800,RESOLUTION=1280x720',
  '480p': 'BANDWIDTH=1680800,RESOLUTION=854x480',
  '360p': 'BANDWIDTH=800800,RESOLUTION=640x360'
};
const masterFor = (names: string[]) =>
  [
    '#EXTM3U',
    '#EXT-X-VERSION:6',
    ...names.flatMap((n) => [`#EXT-X-STREAM-INF:${MASTERS[n]}`, `${n}/index.m3u8`])
  ].join('\n');

function harness(
  opts: { startIds?: (string | null)[]; complete?: ('done' | 'still-live' | 'gone')[] } = {}
) {
  let clock = 0;
  let master = '#EXTM3U\n720p/index.m3u8\n';
  const files = new Map<string, [string, number][]>(); // `${user}/${rendition}` -> playlist entries
  const puts = new Map<string, string>();
  const completes: {
    id: string;
    stats: { durationSeconds: number; sizeBytes: number; renditions: string[] };
  }[] = [];
  const startIds = [...(opts.startIds ?? ['rec-1'])];
  const completeResults = [...(opts.complete ?? ['done'])];
  const rec = new Recorder({
    readPlaylist: async (u, r) =>
      files.has(`${u}/${r}`) ? playlist(files.get(`${u}/${r}`)!) : null,
    readMaster: async () => master,
    readSegment: async (_u, _r, f) => new TextEncoder().encode(`data:${f}`),
    put: async (key, body) =>
      void puts.set(key, typeof body === 'string' ? body : new TextDecoder().decode(body)),
    api: {
      start: async () => (startIds.length > 1 ? startIds.shift()! : startIds[0]),
      complete: async (id, stats) => {
        completes.push({ id, stats });
        return completeResults.length > 1 ? completeResults.shift()! : completeResults[0];
      }
    },
    now: () => clock,
    graceMs: 20_000,
    playlistEveryMs: 30_000
  });
  return {
    rec,
    files,
    puts,
    completes,
    setSegments: (u: string, r: string, e: [string, number][]) => files.set(`${u}/${r}`, e),
    advance: (ms: number) => (clock += ms),
    setMaster: (m: string) => (master = m)
  };
}

describe('recorder', () => {
  it('parses media playlists and builds VOD playlists', () => {
    assert.deepEqual(
      parseMediaPlaylist(
        playlist([
          ['seg_00001.ts', 2],
          ['seg_00002.ts', 1.5]
        ])
      ),
      [
        { duration: 2, file: 'seg_00001.ts' },
        { duration: 1.5, file: 'seg_00002.ts' }
      ]
    );
    const entries = [
      { seq: 0, duration: 2, discontinuity: false },
      { seq: 1, duration: 2.4, discontinuity: true }
    ];
    const event = buildVodPlaylist(entries, false);
    assert.ok(event.includes('#EXT-X-PLAYLIST-TYPE:EVENT') && !event.includes('ENDLIST'));
    const vod = buildVodPlaylist(entries, true);
    assert.ok(vod.includes('#EXT-X-PLAYLIST-TYPE:VOD') && vod.trim().endsWith('#EXT-X-ENDLIST'));
    assert.ok(vod.includes('#EXT-X-TARGETDURATION:3'));
    assert.ok(vod.includes('#EXT-X-DISCONTINUITY\n#EXTINF:2.400000,\n000001.ts'));
  });

  it('uploads each new segment once, plus the master playlist', async () => {
    const h = harness();
    h.setSegments('alice', '720p', [
      ['seg_00000.ts', 2],
      ['seg_00001.ts', 2]
    ]);
    h.setSegments('alice', '360p', [['seg_00000.ts', 2]]);
    await h.rec.capture('alice', ['720p', '360p'], 1);
    h.setSegments('alice', '720p', [
      ['seg_00001.ts', 2],
      ['seg_00002.ts', 2]
    ]); // window slid
    await h.rec.capture('alice', ['720p', '360p'], 1);
    assert.deepEqual([...h.puts.keys()].filter((k) => k.endsWith('.ts')).sort(), [
      'recordings/rec-1/360p/000000.ts',
      'recordings/rec-1/720p/000000.ts',
      'recordings/rec-1/720p/000001.ts',
      'recordings/rec-1/720p/000002.ts'
    ]);
    assert.equal(h.puts.get('recordings/rec-1/720p/000002.ts'), 'data:seg_00002.ts');
    assert.ok(h.puts.has('recordings/rec-1/master.m3u8'));
    assert.deepEqual(h.rec.snapshot()[0].segments, { '720p': 3, '360p': 1 });
  });

  it('waits when the API has no recording yet', async () => {
    const h = harness({ startIds: [null] });
    h.setSegments('alice', '720p', [['seg_00000.ts', 2]]);
    await h.rec.capture('alice', ['720p'], 1);
    assert.equal(h.puts.size, 0);
    assert.equal(h.rec.snapshot().length, 0);
  });

  it('continues the same recording across an FFmpeg restart with a discontinuity', async () => {
    const h = harness();
    h.setSegments('alice', '720p', [
      ['seg_00000.ts', 2],
      ['seg_00001.ts', 2]
    ]);
    await h.rec.capture('alice', ['720p'], 1);
    h.setSegments('alice', '720p', [['seg_00000.ts', 2]]); // new process restarts numbering
    await h.rec.capture('alice', ['720p'], 2);
    assert.ok(h.puts.has('recordings/rec-1/720p/000002.ts'), 'sequence continues');
    h.advance(1);
    await h.rec.sweep(new Set());
    h.advance(20_000);
    await h.rec.sweep(new Set());
    const final = h.puts.get('recordings/rec-1/720p/index.m3u8')!;
    assert.ok(final.includes('#EXT-X-DISCONTINUITY\n#EXTINF:2.000000,\n000002.ts'));
  });

  it('finalises after the grace period and reports stats', async () => {
    const h = harness();
    h.setSegments('alice', '720p', [
      ['a.ts', 2],
      ['b.ts', 2],
      ['c.ts', 1.6]
    ]);
    h.setSegments('alice', '360p', [
      ['a.ts', 2],
      ['b.ts', 2],
      ['c.ts', 1.6]
    ]);
    await h.rec.capture('alice', ['720p', '360p'], 1);
    h.advance(19_000);
    await h.rec.sweep(new Set());
    assert.equal(h.completes.length, 0, 'still inside grace');
    await h.rec.sweep(new Set(['alice']));
    h.advance(2_000);
    await h.rec.sweep(new Set());
    assert.equal(h.completes.length, 1);
    assert.deepEqual(h.completes[0].stats.renditions.sort(), ['360p', '720p']);
    assert.equal(h.completes[0].stats.durationSeconds, 6);
    assert.ok(h.completes[0].stats.sizeBytes > 0);
    assert.ok(h.puts.get('recordings/rec-1/360p/index.m3u8')!.includes('#EXT-X-ENDLIST'));
    assert.equal(h.rec.snapshot().length, 0);
  });

  it('keeps waiting while the API says the stream is still live', async () => {
    const h = harness({ complete: ['still-live', 'done'] });
    h.setSegments('alice', '720p', [['a.ts', 2]]);
    await h.rec.capture('alice', ['720p'], 1);
    h.advance(21_000);
    await h.rec.sweep(new Set());
    assert.equal(h.rec.snapshot().length, 1);
    h.advance(5_000);
    await h.rec.sweep(new Set());
    assert.equal(h.completes.length, 1, 'retries no sooner than 10s');
    h.advance(6_000);
    await h.rec.sweep(new Set());
    assert.equal(h.completes.length, 2);
    assert.equal(h.rec.snapshot().length, 0);
  });

  it('finalises the old recording when a new broadcast starts', async () => {
    const h = harness({ startIds: ['rec-1', 'rec-2'] });
    h.setSegments('alice', '720p', [['a.ts', 2]]);
    await h.rec.capture('alice', ['720p'], 1);
    h.setSegments('alice', '720p', [['x.ts', 2]]);
    await h.rec.capture('alice', ['720p'], 2);
    assert.equal(h.completes[0].id, 'rec-1');
    assert.equal(h.rec.snapshot()[0].recordingId, 'rec-2');
    assert.ok(h.puts.has('recordings/rec-2/720p/000000.ts'));
  });

  it('keeps only renditions that cover the whole recording', () => {
    const d = new Map([
      ['720p', 126],
      ['480p', 308],
      ['360p', 308]
    ]);
    assert.deepEqual(completeRenditions(d), ['480p', '360p']);
    assert.deepEqual(
      completeRenditions(
        new Map([
          ['720p', 300],
          ['480p', 304]
        ])
      ),
      ['720p', '480p']
    );
  });

  it('drops a rung from the replay master when the source resolution changed mid-stream', async () => {
    const h = harness();
    const segs = (n: number) =>
      Array.from(
        { length: n },
        (_, i) => [`seg_${String(i).padStart(5, '0')}.ts`, 2] as [string, number]
      );
    // Run 1: 720p source, three rungs, 60 s.
    h.setMaster(masterFor(['720p', '480p', '360p']));
    for (const r of ['720p', '480p', '360p']) h.setSegments('alice', r, segs(30));
    await h.rec.capture('alice', ['720p', '480p', '360p'], 1);
    // Run 2 after a reconnect: 540p source, no 720p rung, 120 s.
    h.files.clear();
    h.setMaster(masterFor(['480p', '360p']));
    for (const r of ['480p', '360p']) h.setSegments('alice', r, segs(60));
    await h.rec.capture('alice', ['480p', '360p'], 2);
    h.advance(1);
    await h.rec.sweep(new Set());
    h.advance(20_000);
    await h.rec.sweep(new Set());
    assert.deepEqual(h.completes[0].stats.renditions, ['480p', '360p']);
    assert.equal(h.completes[0].stats.durationSeconds, 180);
    const finalMaster = h.puts.get('recordings/rec-1/master.m3u8')!;
    assert.ok(!finalMaster.includes('720p/index.m3u8'), finalMaster);
    assert.ok(finalMaster.indexOf('480p/index.m3u8') < finalMaster.indexOf('360p/index.m3u8'));
  });

  it('resumes a recording after a transcoder restart instead of overwriting it', async () => {
    // Shared "object storage" and "Redis", like in production.
    const puts = new Map<string, string>();
    const saved = new Map<string, SavedRecording>();
    let files: [string, number][] = [];
    const completes: { durationSeconds: number; renditions: string[] }[] = [];
    let clock = 0;
    const make = (): Recorder => {
      const deps: RecorderDeps = {
        readPlaylist: async () => (files.length ? playlist(files) : null),
        readMaster: async () => masterFor(['480p']),
        readSegment: async (_u, _r, f) => new TextEncoder().encode(`data:${f}`),
        put: async (key, body) =>
          void puts.set(key, typeof body === 'string' ? body : new TextDecoder().decode(body)),
        api: {
          start: async () => 'rec-1', // the API returns the same, still-open recording
          complete: async (_id, stats) => (completes.push(stats), 'done')
        },
        store: {
          load: async (id) => saved.get(id) ?? null,
          save: async (id, st) => void saved.set(id, structuredClone(st)),
          remove: async (id) => void saved.delete(id)
        },
        now: () => clock
      };
      return new Recorder(deps);
    };

    // First transcoder process: three segments uploaded.
    const first = make();
    files = [
      ['seg_00000.ts', 2],
      ['seg_00001.ts', 2],
      ['seg_00002.ts', 2]
    ];
    await first.capture('ana', ['480p'], 1);
    assert.equal(puts.get('recordings/rec-1/480p/000000.ts'), 'data:seg_00000.ts');

    // The transcoder restarts: a new process, new FFmpeg run, fresh files from seg_00000 again.
    const second = make();
    files = [
      ['seg_00000.ts', 2],
      ['seg_00001.ts', 2]
    ];
    await second.capture('ana', ['480p'], 2);

    // The first part of the replay is untouched and the new segments come after it.
    assert.equal(puts.get('recordings/rec-1/480p/000000.ts'), 'data:seg_00000.ts');
    assert.equal(puts.get('recordings/rec-1/480p/000002.ts'), 'data:seg_00002.ts');
    assert.equal(puts.get('recordings/rec-1/480p/000003.ts'), 'data:seg_00000.ts');
    assert.equal(puts.get('recordings/rec-1/480p/000004.ts'), 'data:seg_00001.ts');

    // Finalised as one 10 s replay with a discontinuity at the restart; saved state is cleared.
    clock += 30_000; // the stream has been gone for longer than the grace period
    await second.sweep(new Set());
    const vod = puts.get('recordings/rec-1/480p/index.m3u8')!;
    assert.equal(parseMediaPlaylist(vod).length, 5);
    assert.equal(vod.split('#EXT-X-DISCONTINUITY').length - 1, 1);
    assert.match(vod, /#EXT-X-ENDLIST/);
    assert.equal(completes.at(-1)?.durationSeconds, 10);
    assert.equal(saved.has('rec-1'), false);
  });
});
