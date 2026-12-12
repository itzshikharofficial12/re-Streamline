#!/usr/bin/env bash
# Publish a synthetic test feed (colour pattern + tone) to a StreamLine stream over RTMP,
# exactly like OBS would. Requires Docker (FFmpeg runs in a container).
#
# Usage: scripts/media/test-publish.sh <username> <stream-key> [seconds=300]
#   1. Create a stream and a stream key, then call "go live" (see docs/api/STREAMS.md)
#   2. Run this script
#   3. Open the watch page: http://localhost:3000/watch/<stream-id>
set -euo pipefail
USERNAME="${1:?username required}"; KEY="${2:?stream key required}"; SECS="${3:-300}"
HOST="${RTMP_HOST:-host.docker.internal}"
echo ">> Publishing test feed to live/$USERNAME for ${SECS}s (Ctrl+C to stop)"
exec docker run --rm linuxserver/ffmpeg -hide_banner -loglevel warning -re \
  -f lavfi -i "testsrc2=size=1280x720:rate=25" -f lavfi -i "sine=frequency=440" -t "$SECS" \
  -c:v libx264 -preset veryfast -tune zerolatency -g 50 -c:a aac \
  -f flv "rtmp://$HOST:1935/live/$USERNAME?user=publisher&pass=$KEY"
