/**
 * Chat load: connects --clients authenticated sockets to one stream's chat; --chatters of
 * them send a message every --interval ms. A separate listener measures end-to-end delivery
 * latency (send -> broadcast received). Reports acks by result code and latency percentiles.
 *
 *   pnpm --filter @streamline/load-tests chat -- --clients 200 --chatters 50 --interval 3000 --seconds 60
 */
import { readFile } from 'node:fs/promises';
import { io, type Socket } from 'socket.io-client';
import { prisma } from '@streamline/database';
import { env, stateFile } from './env.js';

const num = (name: string, d: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const clients = num('clients', 200);
const chatters = num('chatters', 50);
const interval = num('interval', 3000);
const seconds = num('seconds', 60);
const streamIndex = num('stream', 0);

const state = JSON.parse(await readFile(stateFile, 'utf8')) as {
  broadcasters: { streamId: string; token: string }[];
  audience: { token: string }[];
};
const streamId = state.broadcasters[streamIndex].streamId;
const pct = (arr: number[], p: number) => {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

function connect(token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = io(env.realtime, {
      transports: ['websocket'],
      extraHeaders: { authorization: `Bearer ${token}` },
      reconnection: false
    });
    const t = setTimeout(() => reject(new Error('connect timeout')), 10000);
    s.on('connect', () => {
      clearTimeout(t);
      s.emit('chat:join', { streamId }, (r: { ok: boolean }) =>
        r.ok ? resolve(s) : reject(new Error('join failed'))
      );
    });
    s.on('connect_error', reject);
  });
}

const t0 = Date.now();
const sockets: Socket[] = [];
const tokens = state.audience.slice(0, clients).map((a) => a.token);
for (let i = 0; i < tokens.length; i += 25) {
  sockets.push(...(await Promise.all(tokens.slice(i, i + 25).map(connect))));
}
const connectMs = Date.now() - t0;
console.log(`connected ${sockets.length} sockets in ${connectMs} ms`);

// Listener: a viewer socket that measures delivery latency of every message.
const listener = await connect(state.broadcasters[streamIndex].token);
const latencies: number[] = [];
let received = 0;
listener.on('chat:message', (m: { body: string }) => {
  received++;
  const sent = Number(/^lt:(\d+):/.exec(m.body)?.[1]);
  if (sent) latencies.push(Date.now() - sent);
});

const acks: Record<string, number> = {};
let sent = 0;
const timers = sockets.slice(0, chatters).map((s, idx) =>
  setInterval(
    () => {
      sent++;
      s.emit(
        'chat:send',
        { streamId, body: `lt:${Date.now()}:${idx} load message` },
        (r: { ok: boolean; error?: { code: string } }) => {
          const k = r.ok ? 'ok' : (r.error?.code ?? 'error');
          acks[k] = (acks[k] ?? 0) + 1;
        }
      );
    },
    interval + Math.floor(Math.random() * 500)
  )
);

await new Promise((r) => setTimeout(r, seconds * 1000));
timers.forEach(clearInterval);
await new Promise((r) => setTimeout(r, 2000)); // let in-flight messages arrive and flush

const persisted = await prisma.chatMessage.count({
  where: { streamId, body: { startsWith: 'lt:' } }
});
const report = {
  streamId,
  clients: sockets.length,
  chatters,
  durationSeconds: seconds,
  connectMs,
  sent,
  acks,
  receivedByListener: received,
  messagesPerSecond: Math.round((acks.ok ?? 0) / seconds),
  deliveryLatencyMs: {
    p50: pct(latencies, 50),
    p95: pct(latencies, 95),
    p99: pct(latencies, 99),
    max: Math.max(0, ...latencies)
  },
  persistedInDb: persisted
};
console.log(JSON.stringify(report, null, 2));
for (const s of [...sockets, listener]) s.disconnect();
await prisma.$disconnect();
process.exit(0);
