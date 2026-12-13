/**
 * Starts one RTMP publisher (FFmpeg in Docker, synthetic 720p30 + tone) per seeded stream,
 * exactly like OBS would. Stops them on Ctrl+C or after --seconds.
 *
 *   pnpm --filter @streamline/load-tests publishers -- --seconds 240
 */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { stateFile } from './env.js';

const i = process.argv.indexOf('--seconds');
const seconds = i > 0 ? Number(process.argv[i + 1]) : 240;
const host = process.env.RTMP_HOST ?? 'host.docker.internal';
const port = process.env.RTMP_PORT ?? '1935';

const state = JSON.parse(await readFile(stateFile, 'utf8')) as {
  run: string;
  broadcasters: { username: string; key: string }[];
};
const names: string[] = [];
for (const b of state.broadcasters) {
  const name = `lt-pub-${b.username}`.replace(/_/g, '-');
  execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
  execFileSync('docker', [
    'run',
    '-d',
    '--name',
    name,
    'linuxserver/ffmpeg',
    '-hide_banner',
    '-loglevel',
    'error',
    '-re',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1280x720:rate=30',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440',
    '-t',
    String(seconds),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-tune',
    'zerolatency',
    '-g',
    '60',
    '-b:v',
    '2500k',
    '-c:a',
    'aac',
    '-f',
    'flv',
    `rtmp://${host}:${port}/live/${b.username}?user=publisher&pass=${b.key}`
  ]);
  names.push(name);
}
console.log(`started ${names.length} publishers for ${seconds}s: ${names.join(', ')}`);
const stop = () => {
  for (const n of names) execFileSync('docker', ['rm', '-f', n], { stdio: 'ignore' });
  console.log('publishers stopped');
  process.exit(0);
};
process.on('SIGINT', stop);
setTimeout(stop, seconds * 1000 + 2000);
