import { execFile } from 'node:child_process';

export interface SourceInfo {
  height: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  /** Frames per second reported for the video track, or null when missing/implausible. */
  frameRate: number | null;
}

/**
 * Parses an ffprobe rate such as `30/1` or `30000/1001`. Live RTSP inputs sometimes report
 * the 90 kHz clock (`90000/1`) or `0/0`; anything outside 1–120 fps is treated as unknown.
 */
export function parseFrameRate(value: string | undefined): number | null {
  if (!value) return null;
  const [num, den = '1'] = value.split('/');
  const fps = Number(num) / Number(den);
  return Number.isFinite(fps) && fps >= 1 && fps <= 120 ? fps : null;
}

/** Inspects a live input with ffprobe (video height, which tracks exist). */
export function probeSource(
  ffprobePath: string,
  input: string,
  timeoutMs = 15000
): Promise<SourceInfo> {
  return new Promise((resolve, reject) => {
    execFile(
      ffprobePath,
      [
        '-v',
        'error',
        '-rtsp_transport',
        'tcp',
        '-show_entries',
        'stream=codec_type,height,avg_frame_rate,r_frame_rate',
        '-of',
        'json',
        input
      ],
      { timeout: timeoutMs },
      (err, stdout) => {
        if (err) return reject(err);
        try {
          const data = JSON.parse(stdout) as {
            streams?: {
              codec_type?: string;
              height?: number;
              avg_frame_rate?: string;
              r_frame_rate?: string;
            }[];
          };
          const streams = data.streams ?? [];
          const video = streams.find((s) => s.codec_type === 'video');
          resolve({
            height: video?.height ?? null,
            hasVideo: !!video,
            hasAudio: streams.some((s) => s.codec_type === 'audio'),
            frameRate: parseFrameRate(video?.avg_frame_rate) ?? parseFrameRate(video?.r_frame_rate)
          });
        } catch (parseErr) {
          reject(parseErr);
        }
      }
    );
  });
}
