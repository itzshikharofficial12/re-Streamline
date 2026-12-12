/** One quality level ("rung") of the adaptive bitrate ladder. */
export interface Rendition {
  name: string;
  height: number;
  videoKbps: number;
}

/** Highest first. Matches the Phase 1 proof of concept settings. */
export const LADDER: readonly Rendition[] = [
  { name: '720p', height: 720, videoKbps: 2800 },
  { name: '480p', height: 480, videoKbps: 1400 },
  { name: '360p', height: 360, videoKbps: 600 }
];

export const AUDIO_KBPS = 128;

/**
 * Chooses the rungs for a source. Never upscales: rungs taller than the source are
 * dropped. A source smaller than the lowest rung gets a single rung at its own height.
 */
export function pickRenditions(sourceHeight: number | null): Rendition[] {
  if (!sourceHeight || sourceHeight <= 0) return [...LADDER];
  const fitting = LADDER.filter((r) => r.height <= sourceHeight);
  if (fitting.length > 0) return fitting;
  const even = Math.max(2, sourceHeight - (sourceHeight % 2));
  const lowest = LADDER[LADDER.length - 1];
  return [{ name: `${even}p`, height: even, videoKbps: lowest.videoKbps }];
}

export interface LadderArgsOptions {
  input: string;
  outDir: string;
  renditions: Rendition[];
  hasAudio: boolean;
  segmentSeconds: number;
  playlistSize: number;
}

/** Builds the FFmpeg arguments that turn one live input into a multi-rendition HLS ladder. */
export function buildFfmpegArgs(o: LadderArgsOptions): string[] {
  const n = o.renditions.length;
  if (n === 0) throw new Error('At least one rendition is required');
  const splitLabels = o.renditions.map((_, i) => `[s${i}]`).join('');
  const scales = o.renditions.map((r, i) => `[s${i}]scale=-2:${r.height}[v${i}]`).join(';');

  const args = [
    '-hide_banner',
    '-loglevel',
    'warning',
    '-nostats',
    '-rtsp_transport',
    'tcp',
    '-i',
    o.input,
    '-filter_complex',
    `[0:v]split=${n}${splitLabels};${scales}`
  ];

  o.renditions.forEach((_, i) => {
    args.push('-map', `[v${i}]`);
    if (o.hasAudio) args.push('-map', '0:a:0');
  });

  args.push(
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-tune',
    'zerolatency',
    '-profile:v',
    'main',
    '-pix_fmt',
    'yuv420p',
    // Keyframe at every segment boundary on every rung so players can switch cleanly.
    '-sc_threshold',
    '0',
    '-force_key_frames',
    `expr:gte(t,n_forced*${o.segmentSeconds})`
  );

  o.renditions.forEach((r, i) => {
    args.push(
      `-b:v:${i}`,
      `${r.videoKbps}k`,
      `-maxrate:v:${i}`,
      `${Math.round(r.videoKbps * 1.07)}k`,
      `-bufsize:v:${i}`,
      `${Math.round(r.videoKbps * 1.5)}k`
    );
  });

  if (o.hasAudio) {
    args.push('-c:a', 'aac', '-b:a', `${AUDIO_KBPS}k`, '-ar', '48000', '-ac', '2');
  }

  const streamMap = o.renditions
    .map((r, i) => (o.hasAudio ? `v:${i},a:${i},name:${r.name}` : `v:${i},name:${r.name}`))
    .join(' ');

  args.push(
    '-f',
    'hls',
    '-hls_time',
    String(o.segmentSeconds),
    '-hls_list_size',
    String(o.playlistSize),
    '-hls_flags',
    'delete_segments+independent_segments+temp_file',
    '-hls_segment_type',
    'mpegts',
    '-hls_segment_filename',
    `${o.outDir}/%v/seg_%05d.ts`,
    '-master_pl_name',
    'master.m3u8',
    '-var_stream_map',
    streamMap,
    `${o.outDir}/%v/index.m3u8`
  );
  return args;
}

/** Counts media segments listed in a playlist. */
export function countSegments(playlist: string): number {
  return playlist.split('\n').filter((l) => l.startsWith('#EXTINF')).length;
}

/** Publishing path `live/<username>` -> username, or null for anything else. */
export function usernameFromPath(path: string): string | null {
  const m = /^live\/([a-z0-9_]{3,30})$/.exec(path);
  return m ? m[1] : null;
}
