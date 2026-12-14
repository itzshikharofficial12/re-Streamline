import { Router, type Request, type Response } from 'express';
import { accountAppealSchema, suspensionLookupSchema } from '@streamline/validation';
import { authService, AuthenticationError } from './auth.service.js';
import { reportError } from '../../lib/monitoring.js';
import { authController } from './auth.controller.js';
import { requireAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';

export function createAuthRouter(): Router {
  const router = Router();

  // Rate limiters for sensitive authentication endpoints
  const authLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10,
    message: 'Too many authentication attempts. Please try again after 15 minutes.'
  });

  const refreshLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 60,
    message: 'Too many refresh attempts. Please try again later.'
  });

  // Endpoints
  router.post('/signup', authLimiter, (req, res) => authController.signup(req, res));
  router.post('/login', authLimiter, (req, res) => authController.login(req, res));
  router.post('/refresh', refreshLimiter, (req, res) => authController.refresh(req, res));
  router.post('/logout', (req, res) => authController.logout(req, res));
  router.get('/me', requireAuth, (req, res) => authController.getMe(req, res));

  // Suspended accounts: see the reason and request a review (credentials required).
  const suspensionRoute =
    (fn: (body: Record<string, unknown>) => Promise<unknown>) =>
    async (req: Request, res: Response) => {
      try {
        res.json({ success: true, data: await fn(req.body ?? {}) });
      } catch (err) {
        if (err instanceof AuthenticationError) {
          res
            .status(err.status ?? 401)
            .json({ success: false, error: { code: err.code, message: err.message } });
          return;
        }
        if (err instanceof Error && err.name === 'ZodError') {
          res.status(400).json({
            success: false,
            error: {
              code: 'VALIDATION_ERROR',
              message:
                (err as { issues?: { message: string }[] }).issues?.[0]?.message ?? 'Invalid input'
            }
          });
          return;
        }
        reportError(err, '[Auth] suspension');
        res.status(500).json({
          success: false,
          error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
        });
      }
    };
  router.post(
    '/suspension',
    authLimiter,
    suspensionRoute(async (b) => {
      const input = suspensionLookupSchema.parse(b);
      return authService.suspension(input.email, input.password);
    })
  );
  router.post(
    '/suspension/appeal',
    authLimiter,
    suspensionRoute(async (b) => {
      const input = accountAppealSchema.parse(b);
      return authService.appealSuspension(input.email, input.password, input.message);
    })
  );

  return router;
}
