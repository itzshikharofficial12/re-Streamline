import { Router } from 'express';
import { analyticsRangeSchema } from '@streamline/validation';
import { requireAuth } from '../../middleware/auth.js';
import { StreamError } from '../streams/streams.service.js';
import { analyticsService as svc } from './analytics.service.js';

/** /analytics — the signed-in creator's own analytics */
export function createAnalyticsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/overview', async (req, res) => {
    const range = analyticsRangeSchema.safeParse(req.query.range);
    if (!range.success) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'range must be 7d, 30d or all' }
      });
      return;
    }
    try {
      res.json({ success: true, data: await svc.overview(req.user!.id, range.data) });
    } catch (err) {
      console.error('[Analytics]', err instanceof Error ? err.message : err);
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Error' } });
    }
  });

  router.get('/streams/:id', async (req, res) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) {
      res
        .status(404)
        .json({ success: false, error: { code: 'STREAM_NOT_FOUND', message: 'Stream not found' } });
      return;
    }
    try {
      res.json({ success: true, data: await svc.stream(req.user!.id, req.params.id) });
    } catch (err) {
      if (err instanceof StreamError) {
        res
          .status(err.status)
          .json({ success: false, error: { code: err.code, message: err.message } });
        return;
      }
      console.error('[Analytics]', err instanceof Error ? err.message : err);
      res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Error' } });
    }
  });

  return router;
}
