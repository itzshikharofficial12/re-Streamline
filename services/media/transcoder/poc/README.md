# HLS proof of concept (Phase 1)

Proves `video file -> FFmpeg -> multi-quality HLS -> hls.js` in isolation, before any app integration.

```bash
./generate-hls.sh                 # 30s synthetic test video
./generate-hls.sh path/to/video.mp4   # or your own file
python3 -m http.server 8090       # serve this folder
# open http://localhost:8090/player.html
```

- Renditions: 720p (2.8 Mbps), 480p (1.4 Mbps), 360p (0.6 Mbps), 2-second segments, keyframes aligned so the player can switch cleanly.
- Uses local `ffmpeg` if present, otherwise Docker (`linuxserver/ffmpeg`).
- The page shows the detected quality levels; use the buttons to force a quality or leave on **Auto**.
- `out/` is git-ignored.
