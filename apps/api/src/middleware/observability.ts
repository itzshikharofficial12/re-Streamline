import crypto from 'node:crypto';
import type { ErrorRequestHandler, Request, RequestHandler } from 'express';
import { pinoHttp } from 'pino-http';
import { logger, reportError } from '../lib/monitoring.js';

/** Full path (Express rewrites req.url inside mounted routers). */
const pathOf = (req: { url?: string; originalUrl?: string }) =>
  (req.originalUrl ?? req.url ?? '').split('?')[0];

const REQUEST_ID = /^[A-Za-z0-9._-]{8,100}$/;
const QUIET = new Set(['/health', '/streams/heartbeat']);

/**
 * One structured log line per request (method, path, status, duration, user, request id).
 * Reuses a well-formed incoming `X-Request-Id` (e.g. from the edge proxy) and echoes it back
 * so a user-reported problem can be matched to the log line and the Sentry event.
 */
export const requestLogger: RequestHandler = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const incoming = req.headers['x-request-id'];
    const id =
      typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
  autoLogging: {
    ignore: (req) => QUIET.has(pathOf(req)) || /\/heartbeat$/.test(pathOf(req))
  },
  customLogLevel: (_req, res, err) =>
    err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
  serializers: {
    req: (req: { id: string; method: string; url: string }) => ({
      id: req.id,
      method: req.method,
      url: req.url.split('?')[0]
    }),
    res: (res: { statusCode: number }) => ({ statusCode: res.statusCode })
  },
  customSuccessMessage: (req, res, ms) =>
    `${req.method} ${pathOf(req)} ${res.statusCode} ${Math.round(ms)}ms`,
  customErrorMessage: (req, res) => `${req.method} ${pathOf(req)} ${res.statusCode} failed`,
  customProps: (req) => ({ userId: (req as Request).user?.id })
});

/** JSON 404 for unknown routes (instead of Express's HTML page). */
export const notFoundHandler: RequestHandler = (_req, res) => {
  res
    .status(404)
    .json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } });
};

/**
 * Last-resort error handler: malformed bodies become 400/413; anything else is logged,
 * reported to Sentry and answered with a generic 500 that carries the request id.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const e = err as { type?: string; status?: number };
  if (e?.type === 'entity.parse.failed') {
    res
      .status(400)
      .json({ success: false, error: { code: 'INVALID_JSON', message: 'Malformed JSON body' } });
    return;
  }
  if (e?.type === 'entity.too.large') {
    res.status(413).json({
      success: false,
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' }
    });
    return;
  }
  const requestId = String(req.id ?? '');
  reportError(err, 'unhandled request error', { requestId, method: req.method, path: req.path });
  if (res.headersSent) return;
  res.status(500).json({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred', requestId }
  });
};
