const num = (value: string | undefined, fallback: number): number =>
  value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : fallback;

export const config = {
  mediaApiUrl: process.env.MEDIAMTX_API_URL ?? 'http://mediamtx:9997',
  rtspUrl: process.env.MEDIAMTX_RTSP_URL ?? 'rtsp://mediamtx:8554',
  hlsDir: process.env.HLS_DIR ?? '/hls',
  redisUrl: process.env.REDIS_URL ?? 'redis://redis:6379',
  pollMs: num(process.env.TRANSCODER_POLL_MS, 2000),
  /** Upper bound on concurrent ladders; extra streams keep the single-quality passthrough. */
  maxJobs: num(process.env.LADDER_MAX_JOBS, 4),
  segmentSeconds: num(process.env.LADDER_SEGMENT_SECONDS, 2),
  playlistSize: num(process.env.LADDER_PLAYLIST_SIZE, 6),
  ffmpegPath: process.env.FFMPEG_PATH ?? 'ffmpeg',
  ffprobePath: process.env.FFPROBE_PATH ?? 'ffprobe',
  stateTtlSeconds: 10
};
