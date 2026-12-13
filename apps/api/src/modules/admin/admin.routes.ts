import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  categorySchema,
  createReportSchema,
  staffInviteSchema,
  staffRoleSchema
} from '@streamline/validation';
import { isStaff } from '@streamline/types';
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

/** Platform staff: ADMIN or SUPER_ADMIN. */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!isStaff(req.user?.role)) {
    res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Admins only' } });
    return;
  }
  next();
}

/** Super admins only (staff management, audit log). */
export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'SUPER_ADMIN') {
    res
      .status(403)
      .json({ success: false, error: { code: 'FORBIDDEN', message: 'Super admins only' } });
    return;
  }
  next();
}

function validate<T>(
  schema: {
    safeParse: (
      v: unknown
    ) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } };
  },
  body: unknown
): T {
  const r = schema.safeParse(body);
  if (!r.success)
    throw new StreamError(400, 'VALIDATION_ERROR', r.error.issues[0]?.message ?? 'Invalid input');
  return r.data;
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
    wrap((req) => svc.closeReport(req.params.id, req.user!, 'RESOLVED'))
  );
  router.post(
    '/reports/:id/dismiss',
    wrap((req) => svc.closeReport(req.params.id, req.user!, 'DISMISSED'))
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
    wrap((req) => svc.suspend(req.user!, req.params.id))
  );
  router.post(
    '/users/:id/unsuspend',
    wrap((req) => svc.unsuspend(req.user!, req.params.id))
  );
  router.get(
    '/streams',
    wrap(async () => ({ streams: await svc.liveStreams() }))
  );
  router.post(
    '/streams/:id/end',
    wrap(async (req) => ({ stream: await svc.endStream(req.user!, req.params.id) }))
  );

  // Categories (admins)
  router.get(
    '/categories',
    wrap(async () => ({ categories: await svc.categories() }))
  );
  router.post(
    '/categories',
    wrap(
      async (req) => ({
        category: await svc.createCategory(req.user!, validate(categorySchema, req.body))
      }),
      201
    )
  );
  router.patch(
    '/categories/:id',
    wrap((req) => svc.updateCategory(req.user!, req.params.id, validate(categorySchema, req.body)))
  );
  router.delete(
    '/categories/:id',
    wrap((req) => svc.deleteCategory(req.user!, req.params.id))
  );

  // Staff & audit log (super admins)
  router.get(
    '/staff',
    requireSuperAdmin,
    wrap(() => svc.staff())
  );
  router.post(
    '/staff',
    requireSuperAdmin,
    wrap(async (req) => {
      const input = validate(staffInviteSchema, req.body);
      return svc.inviteStaff(req.user!, input.email, input.role);
    })
  );
  router.patch(
    '/staff/:id',
    requireSuperAdmin,
    wrap((req) => svc.setRole(req.user!, req.params.id, validate(staffRoleSchema, req.body).role))
  );
  router.delete(
    '/staff/invites/:id',
    requireSuperAdmin,
    wrap((req) => svc.cancelInvite(req.user!, req.params.id))
  );
  router.get(
    '/audit',
    requireSuperAdmin,
    wrap(async (req) => ({ entries: await svc.auditLog(Number(req.query.limit) || 100) }))
  );
  return router;
}
