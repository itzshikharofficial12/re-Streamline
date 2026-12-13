import { createApp } from './app.js';
import { startMediaSync } from './modules/media/media.sync.js';
import { closeRedis, getRedis } from './lib/redis.js';
import { ensurePublicMedia } from './lib/storage.js';
import {
  errMessage,
  flushMonitoring,
  initMonitoring,
  installProcessHandlers,
  logger
} from './lib/monitoring.js';

// Error capture only (no auto-instrumentation), so initialising after imports is fine.
initMonitoring();
installProcessHandlers();

const port = Number(process.env.API_PORT || process.env.PORT || 4000);
const app = createApp();

const server = app.listen(port, () => {
  logger.info(`[Streamline API] Running on http://localhost:${port}`);
  logger.info(`[Streamline API] Health check available at http://localhost:${port}/health`);
});

void ensurePublicMedia().catch((err) =>
  logger.warn({ err: errMessage(err) }, '[Storage] object storage not ready')
);
getRedis(); // connect early; playback falls back to passthrough while unavailable
const stopMediaSync = startMediaSync();

const shutdown = (signal: string) => {
  logger.info(`[Streamline API] Received ${signal}. Gracefully shutting down...`);
  stopMediaSync();
  void closeRedis();
  server.close(async () => {
    logger.info('[Streamline API] HTTP server closed.');
    await flushMonitoring();
    process.exit(0);
  });

  setTimeout(() => {
    logger.error('[Streamline API] Force shutdown after timeout.');
    process.exit(1);
  }, 5000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
