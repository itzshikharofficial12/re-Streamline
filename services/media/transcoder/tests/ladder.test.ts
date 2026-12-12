import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildFfmpegArgs, countSegments, pickRenditions, usernameFromPath } from '../src/ladder.ts';

describe('ladder', () => {
  it('pickRenditions never upscales', () => {
    assert.deepEqual(
      pickRenditions(1080).map((r) => r.name),
      ['720p', '480p', '360p']
    );
    assert.deepEqual(
      pickRenditions(720).map((r) => r.name),
      ['720p', '480p', '360p']
    );
    assert.deepEqual(
      pickRenditions(540).map((r) => r.name),
      ['480p', '360p']
    );
    assert.deepEqual(
      pickRenditions(360).map((r) => r.name),
      ['360p']
    );
  });

  it('pickRenditions handles tiny and unknown sources', () => {
    assert.deepEqual(
      pickRenditions(241).map((r) => [r.name, r.height]),
      [['240p', 240]]
    );
    assert.equal(pickRenditions(null).length, 3);
  });

  it('buildFfmpegArgs maps one video + audio output per rendition with aligned keyframes', () => {
    const args = buildFfmpegArgs({
      input: 'rtsp://mediamtx:8554/live/alice',
      outDir: '/hls/alice',
      renditions: pickRenditions(720),
      hasAudio: true,
      segmentSeconds: 2,
      playlistSize: 6
    });
    const joined = args.join(' ');
    assert.ok(joined.includes('-i rtsp://mediamtx:8554/live/alice'));
    assert.ok(
      joined.includes(
        '[0:v]split=3[s0][s1][s2];[s0]scale=-2:720[v0];[s1]scale=-2:480[v1];[s2]scale=-2:360[v2]'
      )
    );
    assert.equal(args.filter((a) => a === '0:a:0').length, 3);
    assert.ok(joined.includes('-force_key_frames expr:gte(t,n_forced*2)'));
    assert.ok(joined.includes('-b:v:0 2800k') && joined.includes('-b:v:2 600k'));
    assert.ok(joined.includes('v:0,a:0,name:720p v:1,a:1,name:480p v:2,a:2,name:360p'));
    assert.equal(args.at(-1), '/hls/alice/%v/index.m3u8');
    assert.ok(joined.includes('-master_pl_name master.m3u8'));
  });

  it('buildFfmpegArgs omits audio when the source has none', () => {
    const args = buildFfmpegArgs({
      input: 'x',
      outDir: '/o',
      renditions: pickRenditions(480),
      hasAudio: false,
      segmentSeconds: 2,
      playlistSize: 6
    });
    assert.equal(args.includes('0:a:0'), false);
    assert.equal(args.includes('aac'), false);
    assert.ok(args.join(' ').includes('v:0,name:480p v:1,name:360p'));
  });

  it('countSegments and usernameFromPath', () => {
    assert.equal(countSegments('#EXTM3U\n#EXTINF:2.0,\na.ts\n#EXTINF:2.0,\nb.ts\n'), 2);
    assert.equal(usernameFromPath('live/alice_01'), 'alice_01');
    assert.equal(usernameFromPath('live/../etc'), null);
    assert.equal(usernameFromPath('other/alice'), null);
  });
});
