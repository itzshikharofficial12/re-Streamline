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
  /**
   * Live rewind (DVR) window: how many seconds of the broadcast stay in the live playlist so
   * viewers can scrub back. Disk per stream is roughly window x total ladder bitrate
   * (20 min ≈ 0.7 GB for 720p/480p/360p). LADDER_PLAYLIST_SIZE (segments) overrides it.
   */
  dvrSeconds: num(process.env.LIVE_DVR_SECONDS, 1200),
  get playlistSize(): number {
    const explicit = num(process.env.LADDER_PLAYLIST_SIZE, 0);
    if (explicit > 0) return explicit;
    return Math.max(6, Math.ceil(this.dvrSeconds / this.segmentSeconds));
  },
  ffmpegPath: process.env.FFMPEG_PATH ?? 'ffmpeg',
  ffprobePath: process.env.FFPROBE_PATH ?? 'ffprobe',
  stateTtlSeconds: 10,
  /** Archive ladders to object storage (Phase 5, ADR-0007). */
  recordingEnabled: process.env.RECORDING_ENABLED !== 'false',
  apiUrl: process.env.API_INTERNAL_URL ?? 'http://host.docker.internal:4000',
  mediaSecret: process.env.MEDIA_AUTH_SECRET ?? 'streamline_dev_media_secret',
  hlsSigningSecret: process.env.HLS_SIGNING_SECRET ?? 'streamline_dev_hls_signing_secret',
  s3: {
    endpoint: process.env.S3_ENDPOINT ?? 'http://minio:9000',
    region: process.env.S3_REGION ?? 'us-east-1',
    accessKeyId: process.env.S3_ACCESS_KEY ?? 'minioadmin',
    secretAccessKey: process.env.S3_SECRET_KEY ?? 'minioadmin',
    bucket: process.env.S3_BUCKET_NAME ?? 'streamline-media'
  }
};
