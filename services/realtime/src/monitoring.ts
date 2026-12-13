import * as Sentry from '@sentry/node';
import { pino } from 'pino';

const env = process.env.NODE_ENV ?? 'development';
const sentryEnabled = !!process.env.SENTRY_DSN;

/**
 * Structured JSON logs (Pino). Pretty-printed in development; silent in tests unless
 * LOG_LEVEL is set. Secrets in request headers are redacted.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL || (env === 'test' ? 'silent' : 'info'),
  base: { service: 'realtime' },
  redact: {
    paths: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
    censor: '[redacted]'
  },
  ...(env === 'development' && process.env.LOG_PRETTY !== 'false'
    ? {
        transport: {
          target: 'pino-pretty',
          options: {
            ignore: 'pid,hostname,service,req,res,responseTime',
            translateTime: 'HH:MM:ss',
            singleLine: true
          }
        }
      }
    : {})
});

/** Error monitoring (Sentry) — only when SENTRY_DSN is set. Call once at startup. */
export function initMonitoring(): void {
  if (!sentryEnabled) return;
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT || env,
    release: process.env.SENTRY_RELEASE,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0)
  });
  logger.info('error monitoring enabled (Sentry)');
}

/** Logs an unexpected error and reports it to Sentry (if configured). */
export function reportError(
  err: unknown,
  message: string,
  context: Record<string, unknown> = {}
): void {
  logger.error({ err, ...context }, message);
  if (sentryEnabled) Sentry.captureException(err, { extra: { message, ...context } });
}

/** Message of an unknown error, for warnings that don't need a stack. */
export const errMessage = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

/** Flushes pending Sentry events (graceful shutdown). */
export async function flushMonitoring(): Promise<void> {
  if (sentryEnabled) await Sentry.flush(2000).catch(() => undefined);
}

/** Last-resort handlers so crashes are recorded before the process exits. */
export function installProcessHandlers(): void {
  process.on('unhandledRejection', (reason) => reportError(reason, 'unhandled promise rejection'));
  process.on('uncaughtException', (err) => {
    reportError(err, 'uncaught exception');
    void flushMonitoring().finally(() => process.exit(1));
  });
}
