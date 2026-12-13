# Load Testing

Tooling lives in `tests/load` (`@streamline/load-tests`). It seeds load-test accounts directly in the database (all usernames start with `lt_`), starts RTMP publishers, simulates HLS viewers with k6, and drives chat with Socket.IO clients.

## Running

With the dev stack up (`docker compose up -d`, `pnpm dev`):

```bash
pnpm --filter @streamline/load-tests seed -- --streams 6 --viewers 250     # accounts, keys, streams
pnpm --filter @streamline/load-tests publishers -- --seconds 330            # one FFmpeg RTMP feed per stream (Docker)
API_PORT=4001 VUS=300 HOLD=120s pnpm --filter @streamline/load-tests viewers  # k6 in Docker
pnpm --filter @streamline/load-tests chat -- --clients 200 --chatters 50 --interval 3000 --seconds 60
pnpm --filter @streamline/load-tests seed -- --cleanup                     # remove lt_ accounts
```

Set `RECORDING_ENABLED=false docker compose up -d transcoder` first unless you want the load streams recorded (≈ 40 MB per stream-minute in MinIO).

What the viewer script does per virtual user: fetch the master playlist, choose a rendition at random, poll the media playlist every 2 s and download new segments (like a player), and send a viewer heartbeat every 10 s.

## Results (2026-12-13, single laptop)

**Environment:** everything on one MacBook (Docker Desktop VM with 8 GB RAM; dev servers on the host). Load generators (FFmpeg publishers, k6, chat clients) ran on the **same machine**, competing for CPU — results are a lower bound, not a capacity statement.

**Scenario:** 6 concurrent 720p30 RTMP streams (4 got the 720p/480p/360p ladder because `LADDER_MAX_JOBS=4`, 2 stayed on single-quality passthrough), 300 HLS viewers (k6, 30 s ramp, 120 s hold), and in parallel 200 connected chat users with 50 sending a message every ~3 s.

| Area             | Result                                                                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HLS delivery     | 33,933 requests, **9.1 GB** delivered at **55 MB/s (~440 Mbps)**; nginx origin answered 26,987/26,987 requests with 200                                    |
| Playlist latency | p50 75 ms, p95 320 ms                                                                                                                                      |
| Segment download | p50 551 ms, p95 **2.05 s** (above the 2 s segment length — some viewers would rebuffer)                                                                    |
| Failed requests  | **1.16%**; a tagged rerun put them on MediaMTX passthrough playlists (~2%) and heartbeats (~1.5%); ladder segments and masters had 0% failures             |
| Viewer counts    | API reported 250-293 concurrent viewers during the hold (heartbeat window lag)                                                                             |
| Chat             | 200 sockets connected in 0.55 s; **898/898** messages acknowledged, delivered and persisted; delivery latency p50 35 ms, p95 355 ms, p99 558 ms (15 msg/s) |
| CPU (peak)       | transcoder **3.6 cores** for 4 ladders (~0.9 core per 720p30 ladder); MediaMTX, nginx, Postgres, Redis, API, realtime each < 10%                           |
| Memory (peak)    | transcoder 503 MiB, Postgres 111 MiB, API/realtime ~57 MiB each                                                                                            |

## Findings

1. **Transcoding is the bottleneck.** ~0.9 core per 720p30 ladder (`-preset veryfast`). At peak MediaMTX logged "reader is too slow, discarding frames" for a ladder input: the laptop ran out of CPU. Size media hosts at about one core per concurrent ladder plus headroom, and keep `LADDER_MAX_JOBS` at or below the core count.
2. **The app tier has lots of headroom.** API, realtime, Postgres and Redis stayed under 10% CPU at 300 viewers + 15 chat msg/s.
3. **Static HLS delivery is cheap.** nginx served everything with no errors; segment latency here reflects CPU contention on one machine. Use a CDN for real audiences.
4. **Heartbeat rate limit was too low for shared IPs.** 120/min per IP per stream allowed only ~20 viewers behind one NAT (offices, campuses, carrier NAT). Raised to 600/min (`HEARTBEAT_RATE_LIMIT`).
5. **Passthrough playlists failed ~2% under load.** Not fully diagnosed (likely client timeouts on MediaMTX's low-latency playlists through Docker Desktop's network); the ladder path had none. Re-test on separate hosts.

## Not tested

- Separate load-generator and server machines, a real network or CDN.
- More than 6 streams or 300 viewers; the PRD targets (500 streams, 50,000 viewers) are design goals that need horizontal scaling (ADR-0002, ADR-0008).
- Browser (WHIP) publishers at scale; the load used RTMP feeds.
