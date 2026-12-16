import { Router, type Request, type Response } from 'express';
import { listRecordingsQuerySchema, updateRecordingSchema } from '@streamline/validation';
import { optionalAuth, requireAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { StreamError } from '../streams/streams.service.js';
import { recordingsService as svc } from './recordings.service.js';
import { reportError } from '../../lib/monitoring.js';

function fail(res: Response, err: unknown): void {
  if (err instanceof StreamError) {
    res
      .status(err.status)
      .json({ success: false, error: { code: err.code, message: err.message } });
    return;
  }
  reportError(err, '[Recordings] Unexpected error');
  res.status(500).json({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = (res: Response) =>
  res.status(404).json({
    success: false,
    error: { code: 'RECORDING_NOT_FOUND', message: 'Recording not found' }
  });

/** /recordings — VOD of past broadcasts */
export function createRecordingsRouter(): Router {
  const router = Router();

  router.get('/', async (req: Request, res: Response) => {
    const parsed = listRecordingsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request',
          details: parsed.error.format()
        }
      });
      return;
    }
    try {
      res.json({ success: true, data: await svc.list(parsed.data) });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/me', requireAuth, async (req, res) => {
    try {
      res.json({ success: true, data: { recordings: await svc.listMine(req.user!.id) } });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/history', requireAuth, async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 6, 1), 20);
    try {
      res.json({ success: true, data: { recordings: await svc.history(req.user!.id, limit) } });
    } catch (err) {
      fail(res, err);
    }
  });

  router.delete('/history', requireAuth, async (req, res) => {
    try {
      res.json({ success: true, data: { cleared: await svc.clearHistory(req.user!.id) } });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/:id/watch', requireAuth, async (req, res) => {
    if (!UUID.test(req.params.id)) return void notFound(res);
    try {
      const p = Number(req.body?.progressSeconds);
      await svc.markWatched(req.params.id, req.user!.id, Number.isFinite(p) ? p : undefined);
      res.json({ success: true, data: { ok: true } });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post(
    '/:id/view',
    createRateLimiter({ windowMs: 60 * 1000, max: 60, message: 'Too many requests.' }),
    optionalAuth,
    async (req, res) => {
      if (!UUID.test(req.params.id)) return void notFound(res);
      try {
        const key = req.user?.id ?? `ip:${req.ip}`;
        res.json({ success: true, data: { viewCount: await svc.countView(req.params.id, key) } });
      } catch (err) {
        fail(res, err);
      }
    }
  );

  for (const method of ['put', 'delete'] as const) {
    router[method]('/:id/like', requireAuth, async (req, res) => {
      if (!UUID.test(req.params.id)) return void notFound(res);
      try {
        res.json({
          success: true,
          data: await svc.setLike(req.params.id, req.user!.id, method === 'put')
        });
      } catch (err) {
        fail(res, err);
      }
    });
  }

  router.get('/:id/chat', optionalAuth, async (req, res) => {
    if (!UUID.test(req.params.id)) return void notFound(res);
    const from = Math.max(0, Number(req.query.from) || 0);
    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);
    try {
      res.json({
        success: true,
        data: await svc.chatReplay(req.params.id, req.user?.id, from, limit)
      });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/:id', optionalAuth, async (req, res) => {
    if (!UUID.test(req.params.id)) return void notFound(res);
    try {
      res.json({ success: true, data: await svc.getForViewer(req.params.id, req.user?.id) });
    } catch (err) {
      fail(res, err);
    }
  });

  router.patch('/:id', requireAuth, async (req, res) => {
    if (!UUID.test(req.params.id)) return void notFound(res);
    const parsed = updateRecordingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request',
          details: parsed.error.format()
        }
      });
      return;
    }
    try {
      const recording = await svc.setPublished(req.params.id, req.user!.id, parsed.data.published);
      res.json({ success: true, data: { recording } });
    } catch (err) {
      fail(res, err);
    }
  });

  router.delete('/:id', requireAuth, async (req, res) => {
    if (!UUID.test(req.params.id)) return void notFound(res);
    try {
      await svc.remove(req.params.id, req.user!.id);
      res.status(204).end();
    } catch (err) {
      fail(res, err);
    }
  });

  return router;
}
