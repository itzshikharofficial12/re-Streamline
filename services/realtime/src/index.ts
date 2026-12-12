import http from 'node:http';
import { Redis } from 'ioredis';
import { config } from './config.js';
import { createRealtimeServer } from './server.js';

const httpServer = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: 'realtime', uptime: process.uptime() }));
    return;
  }
  res.writeHead(404).end();
});

const redisOpts = { maxRetriesPerRequest: 1 };
const pub = new Redis(config.redisUrl, redisOpts);
const sub = new Redis(config.redisUrl, redisOpts);
const adapterSub = new Redis(config.redisUrl, redisOpts);
let warned = false;
for (const r of [pub, sub, adapterSub]) {
  r.on('error', (err) => {
    if (!warned) console.warn('[realtime] Redis unavailable:', err.message);
    warned = true;
  });
  r.on('ready', () => (warned = false));
}

const realtime = await createRealtimeServer(httpServer, { redis: { pub, sub, adapterSub } });

httpServer.listen(config.port, () => {
  console.log(`[Streamline Realtime] Socket.IO on http://localhost:${config.port}`);
});

const shutdown = async (signal: string) => {
  console.log(`[Streamline Realtime] ${signal} received, shutting down`);
  await realtime.close();
  for (const r of [pub, sub, adapterSub]) r.disconnect();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
