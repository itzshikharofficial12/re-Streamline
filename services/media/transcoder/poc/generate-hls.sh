#!/usr/bin/env bash
# Phase 1 proof of concept: video file -> multi-quality (ABR) HLS.
#
# Usage:  ./generate-hls.sh [input-video]
#   No input given -> a 30s synthetic test video (colour pattern + tone) is used.
# Output: ./out/master.m3u8, ./out/<rendition>/index.m3u8 + .ts segments
#
# Uses a local `ffmpeg` if installed, otherwise runs FFmpeg in Docker
# (linuxserver/ffmpeg), so no host install is required.
set -euo pipefail
cd "$(dirname "$0")"

OUT=out
SEG=2          # segment length (seconds)
FPS=25
GOP=$((SEG * FPS))   # keyframe every segment so renditions switch cleanly

INPUT="${1:-}"
if command -v ffmpeg >/dev/null 2>&1; then
  FF=(ffmpeg)
elif command -v docker >/dev/null 2>&1; then
  FF=(docker run --rm -v "$PWD":/work -w /work linuxserver/ffmpeg)
else
  echo "Need either ffmpeg or docker installed." >&2; exit 1
fi

rm -rf "$OUT"; mkdir -p "$OUT"

if [[ -n "$INPUT" ]]; then
  [[ -f "$INPUT" ]] || { echo "Input not found: $INPUT" >&2; exit 1; }
  SRC=(-i "$INPUT"); AUDIO_MAP="0:a:0"
else
  SRC=(-f lavfi -i "testsrc2=size=1280x720:rate=$FPS" -f lavfi -i "sine=frequency=440:sample_rate=48000" -t 30)
  AUDIO_MAP="1:a"
fi

echo ">> Encoding 3 renditions (720p / 480p / 360p) ..."
"${FF[@]}" -hide_banner -loglevel warning -y "${SRC[@]}" \
  -filter_complex "[0:v]split=3[a][b][c];[a]scale=-2:720[v720];[b]scale=-2:480[v480];[c]scale=-2:360[v360]" \
  -map "[v720]" -map "[v480]" -map "[v360]" \
  -map "$AUDIO_MAP" -map "$AUDIO_MAP" -map "$AUDIO_MAP" \
  -c:v libx264 -preset veryfast -profile:v main -pix_fmt yuv420p -r "$FPS" \
  -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
  -b:v:0 2800k -maxrate:v:0 3000k -bufsize:v:0 4200k \
  -b:v:1 1400k -maxrate:v:1 1500k -bufsize:v:1 2100k \
  -b:v:2 600k  -maxrate:v:2 650k  -bufsize:v:2 900k \
  -c:a aac -b:a 128k -ar 48000 -ac 2 \
  -f hls -hls_time "$SEG" -hls_playlist_type vod -hls_flags independent_segments \
  -hls_segment_type mpegts -hls_segment_filename "$OUT/%v/seg_%03d.ts" \
  -master_pl_name master.m3u8 \
  -var_stream_map "v:0,a:0,name:720p v:1,a:1,name:480p v:2,a:2,name:360p" \
  "$OUT/%v/index.m3u8"

echo ">> Done. Output in $(pwd)/$OUT"
ls "$OUT"
