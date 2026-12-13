import { Router, type NextFunction, type Request, type Response } from 'express';
import { createReportSchema } from '@streamline/validation';
import { requireAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { StreamError } from '../streams/streams.service.js';
import { reportsService } from '../reports/reports.service.js';
import { adminService as svc } from './admin.service.js';
import { reportError } from '../../lib/monitoring.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function wrap(fn: (req: Request) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response) => {
    if (req.params.id !== undefined && !UUID.test(req.params.id)) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
      return;
    }
    try {
      res.status(status).json({ success: true, data: (await fn(req)) ?? {} });
    } catch (err) {
      if (err instanceof StreamError) {
        res
          .status(err.status)
          .json({ success: false, error: { code: err.code, message: err.message } });
        return;
      }
      reportError(err, '[Admin]');
      res.status(500).json({
        success: false,
        error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
      });
    }
  };
}

/** Only platform admins (User.role = ADMIN). */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'ADMIN') {
    res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Admins only' } });
    return;
  }
  next();
}

/** POST /reports — any signed-in user can report a stream, chat message or user. */
export function createReportsRouter(): Router {
  const router = Router();
  router.post(
    '/',
    requireAuth,
    createRateLimiter({
      windowMs: 60 * 60 * 1000,
      max: 20,
      message: 'Too many reports. Please try again later.'
    }),
    async (req, res) => {
      const parsed = createReportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid report',
            details: parsed.error.format()
          }
        });
        return;
      }
      return wrap(() => reportsService.create(req.user!.id, parsed.data), 201)(req, res);
    }
  );
  return router;
}

/** /admin — platform administration. */
export function createAdminRouter(): Router {
  const router = Router();
  router.use(requireAuth, requireAdmin);
  router.get(
    '/overview',
    wrap(() => svc.overview())
  );
  router.get(
    '/reports',
    wrap(async (req) => {
      const status = String(req.query.status ?? 'OPEN').toUpperCase();
      if (!['OPEN', 'RESOLVED', 'DISMISSED'].includes(status))
        throw new StreamError(400, 'VALIDATION_ERROR', 'Invalid status');
      return { reports: await svc.reports(status as 'OPEN' | 'RESOLVED' | 'DISMISSED') };
    })
  );
  router.post(
    '/reports/:id/resolve',
    wrap((req) => svc.closeReport(req.params.id, req.user!.id, 'RESOLVED'))
  );
  router.post(
    '/reports/:id/dismiss',
    wrap((req) => svc.closeReport(req.params.id, req.user!.id, 'DISMISSED'))
  );
  router.get(
    '/users',
    wrap(async (req) => ({
      users: await svc.users(
        typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : undefined
      )
    }))
  );
  router.post(
    '/users/:id/suspend',
    wrap((req) => svc.suspend(req.user!.id, req.params.id))
  );
  router.post(
    '/users/:id/unsuspend',
    wrap((req) => svc.unsuspend(req.params.id))
  );
  router.get(
    '/streams',
    wrap(async () => ({ streams: await svc.liveStreams() }))
  );
  router.post(
    '/streams/:id/end',
    wrap(async (req) => ({ stream: await svc.endStream(req.params.id) }))
  );
  return router;
}
