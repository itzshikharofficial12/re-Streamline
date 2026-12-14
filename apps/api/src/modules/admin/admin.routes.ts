import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  adminUsersQuerySchema,
  appealResolveSchema,
  auditQuerySchema,
  categorySchema,
  createReportSchema,
  endStreamSchema,
  platformSettingsSchema,
  reportBulkSchema,
  reportCloseSchema,
  reportListQuerySchema,
  reportPrioritySchema,
  staffInviteSchema,
  staffRoleSchema,
  suspendSchema
} from '@streamline/validation';
import { getPlatformSettings, toPlatformStatus } from '../../lib/platform.js';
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
    '/dashboard',
    wrap(() => svc.dashboard())
  );

  // Reports queue
  router.get(
    '/reports',
    wrap(async (req) => {
      const q = validate(reportListQuerySchema, req.query);
      return svc.reportPage(q, req.user!.id);
    })
  );
  router.post(
    '/reports/bulk',
    wrap((req) => {
      const input = validate(reportBulkSchema, req.body);
      return svc.bulkClose(req.user!, input.ids, input.action, input.resolution);
    })
  );
  router.post(
    '/reports/:id/resolve',
    wrap((req) =>
      svc.closeReport(
        req.params.id,
        req.user!,
        'RESOLVED',
        validate(reportCloseSchema, req.body ?? {}).resolution
      )
    )
  );
  router.post(
    '/reports/:id/dismiss',
    wrap((req) =>
      svc.closeReport(
        req.params.id,
        req.user!,
        'DISMISSED',
        validate(reportCloseSchema, req.body ?? {}).resolution
      )
    )
  );
  router.post(
    '/reports/:id/claim',
    wrap((req) => svc.assignReport(req.user!, req.params.id, true))
  );
  router.post(
    '/reports/:id/unclaim',
    wrap((req) => svc.assignReport(req.user!, req.params.id, false))
  );
  router.patch(
    '/reports/:id',
    wrap((req) =>
      svc.setReportPriority(
        req.user!,
        req.params.id,
        validate(reportPrioritySchema, req.body).priority
      )
    )
  );
  router.post(
    '/messages/:id/delete',
    wrap((req) => svc.deleteMessage(req.user!, req.params.id))
  );

  // Users
  router.get(
    '/users',
    wrap((req) => svc.userPage(validate(adminUsersQuerySchema, req.query)))
  );
  router.get(
    '/users/:id',
    wrap((req) => svc.userDetail(req.params.id))
  );
  router.post(
    '/users/:id/suspend',
    wrap((req) => svc.suspend(req.user!, req.params.id, validate(suspendSchema, req.body ?? {})))
  );
  router.post(
    '/users/:id/unsuspend',
    wrap((req) => svc.unsuspend(req.user!, req.params.id))
  );
  router.post(
    '/users/:id/revoke-sessions',
    wrap((req) => svc.revokeSessions(req.user!, req.params.id))
  );
  router.post(
    '/users/:id/verify-email',
    wrap((req) => svc.verifyEmail(req.user!, req.params.id))
  );

  // Live streams
  router.get(
    '/streams',
    wrap(async () => ({ streams: await svc.liveStreams() }))
  );
  router.post(
    '/streams/:id/end',
    wrap(async (req) => ({
      stream: await svc.endStream(
        req.user!,
        req.params.id,
        validate(endStreamSchema, req.body ?? {})
      )
    }))
  );

  // Account appeals
  router.get(
    '/appeals',
    wrap(async (req) => {
      const s = String(req.query.status ?? '').toUpperCase();
      const status = ['PENDING', 'APPROVED', 'DENIED'].includes(s)
        ? (s as 'PENDING' | 'APPROVED' | 'DENIED')
        : undefined;
      return { appeals: await svc.appeals(status) };
    })
  );
  router.post(
    '/appeals/:id/resolve',
    wrap(async (req) => {
      const input = validate(appealResolveSchema, req.body);
      return {
        appeal: await svc.resolveAppeal(req.user!, req.params.id, input.approve, input.resolution)
      };
    })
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

  // Platform settings (read: admins; write: super admins)
  router.get(
    '/settings',
    wrap(() => svc.getSettings())
  );
  router.patch(
    '/settings',
    requireSuperAdmin,
    wrap((req) => svc.updateSettings(req.user!, validate(platformSettingsSchema, req.body)))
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
    wrap(async (req) => {
      const q = validate(auditQuerySchema, req.query);
      return svc.auditPage(q);
    })
  );
  router.get('/audit/export', requireSuperAdmin, async (req, res) => {
    try {
      const q = validate(auditQuerySchema, req.query);
      const csv = await svc.auditCsv(q);
      res
        .status(200)
        .type('text/csv')
        .setHeader(
          'Content-Disposition',
          `attachment; filename="streamline-audit-${new Date().toISOString().slice(0, 10)}.csv"`
        )
        .send(csv);
    } catch (err) {
      if (err instanceof StreamError) {
        res
          .status(err.status)
          .json({ success: false, error: { code: err.code, message: err.message } });
        return;
      }
      reportError(err, '[Admin] audit export');
      res.status(500).json({
        success: false,
        error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
      });
    }
  });
  return router;
}

/** GET /platform/status — public: announcement, maintenance, sign-ups, legal contacts. */
export function createPlatformRouter(): Router {
  const router = Router();
  router.get('/status', async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'public, max-age=15');
      res.json({ success: true, data: toPlatformStatus(await getPlatformSettings()) });
    } catch (err) {
      reportError(err, '[Platform] status');
      res.status(500).json({
        success: false,
        error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
      });
    }
  });
  return router;
}
