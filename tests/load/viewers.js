/* global open, __ENV, __VU */
// k6 HLS viewer load: each virtual user behaves like a player — fetches the master playlist,
// picks a rendition, then polls its media playlist every 2 s and downloads new segments —
// and sends a viewer heartbeat every 10 s. Targets come from targets.json (see viewers.sh).
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const targets = JSON.parse(open('./.load-targets.json'));
const VUS = Number(__ENV.VUS || 200);
const segmentMs = new Trend('segment_ms', true);
const playlistMs = new Trend('playlist_ms', true);
const segmentBytes = new Counter('segment_bytes');
const heartbeatsOk = new Counter('heartbeats_ok');

export const options = {
  scenarios: {
    viewers: {
      executor: 'ramping-vus',
      stages: [
        { duration: __ENV.RAMP || '30s', target: VUS },
        { duration: __ENV.HOLD || '90s', target: VUS },
        { duration: '10s', target: 0 }
      ],
      gracefulRampDown: '5s'
    }
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    // Per request type, so the summary shows where failures come from.
    'http_req_failed{kind:segment}': ['rate<0.01'],
    'http_req_failed{kind:playlist}': ['rate<0.01'],
    'http_req_failed{kind:heartbeat}': ['rate<0.01'],
    'http_req_failed{kind:master}': ['rate<0.01'],
    'http_req_duration{kind:segment}': ['p(95)<1500'],
    segment_ms: ['p(95)<1500'],
    playlist_ms: ['p(95)<500']
  }
};

const base = (url) => url.slice(0, url.lastIndexOf('/') + 1);
const uris = (text) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

export default function () {
  const t = targets[(__VU - 1) % targets.length];
  const clientId = `00000000-0000-4000-8000-${String(__VU).padStart(12, '0')}`;
  const master = http.get(t.playbackUrl, { tags: { kind: 'master' } });
  if (!check(master, { 'master 200': (r) => r.status === 200 })) return sleep(2);
  const variants = uris(master.body);
  // Ladder masters list renditions; pick one at random (simulates mixed bandwidth).
  const variantUrl =
    variants.length > 1
      ? base(t.playbackUrl) + variants[Math.floor(Math.random() * variants.length)]
      : base(t.playbackUrl) + variants[0];
  const seen = new Set();
  let lastBeat = 0;
  const end = Date.now() + 60_000; // re-pick a rendition every minute
  while (Date.now() < end) {
    if (Date.now() - lastBeat > 10_000) {
      const hb = http.post(
        `${t.api}/streams/${t.streamId}/viewers/heartbeat`,
        JSON.stringify({ clientId }),
        {
          headers: {
            'Content-Type': 'application/json',
            Origin: t.origin,
            'X-Requested-With': 'k6'
          },
          tags: { kind: 'heartbeat' }
        }
      );
      if (hb.status === 200) heartbeatsOk.add(1);
      lastBeat = Date.now();
    }
    const pl = http.get(variantUrl, { tags: { kind: 'playlist' } });
    playlistMs.add(pl.timings.duration);
    if (pl.status === 200) {
      const segs = uris(pl.body)
        .filter((u) => !seen.has(u))
        .slice(-3);
      for (const s of segs) {
        const r = http.get(base(variantUrl) + s, { tags: { kind: 'segment' } });
        if (r.status === 200) {
          segmentMs.add(r.timings.duration);
          segmentBytes.add(r.body ? r.body.length : 0);
        }
        seen.add(s);
      }
    }
    sleep(2);
  }
}
