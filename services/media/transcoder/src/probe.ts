import { execFile } from 'node:child_process';

export interface SourceInfo {
  height: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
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
        'stream=codec_type,height',
        '-of',
        'json',
        input
      ],
      { timeout: timeoutMs },
      (err, stdout) => {
        if (err) return reject(err);
        try {
          const data = JSON.parse(stdout) as {
            streams?: { codec_type?: string; height?: number }[];
          };
          const streams = data.streams ?? [];
          const video = streams.find((s) => s.codec_type === 'video');
          resolve({
            height: video?.height ?? null,
            hasVideo: !!video,
            hasAudio: streams.some((s) => s.codec_type === 'audio')
          });
        } catch (parseErr) {
          reject(parseErr);
        }
      }
    );
  });
}
