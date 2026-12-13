import express, { Router, type Request, type Response } from 'express';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  updateProfileSchema,
  verifyEmailSchema
} from '@streamline/validation';
import { prisma } from '@streamline/database';
import { requireAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { StreamError } from '../streams/streams.service.js';
import { authService } from '../auth/auth.service.js';
import { clearAuthCookies, setAuthCookies } from '../auth/auth.controller.js';
import { AVATAR_MAX_BYTES, accountService as svc } from './account.service.js';
import { reportError } from '../../lib/monitoring.js';

type Schema<T> = {
  safeParse: (
    v: unknown
  ) => { success: true; data: T } | { success: false; error: { format: () => unknown } };
};

/** Validates the body with `schema`, runs `fn`, and maps errors to the standard envelope. */
function handle<T>(
  schema: Schema<T> | null,
  fn: (req: Request, res: Response, body: T) => Promise<unknown>
) {
  return async (req: Request, res: Response) => {
    let body = undefined as T;
    if (schema) {
      const parsed = schema.safeParse(req.body);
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
      body = parsed.data;
    }
    try {
      const data = await fn(req, res, body);
      if (!res.headersSent) res.json({ success: true, data: data ?? {} });
    } catch (err) {
      if (err instanceof StreamError) {
        res
          .status(err.status)
          .json({ success: false, error: { code: err.code, message: err.message } });
        return;
      }
      reportError(err, '[Account]');
      res.status(500).json({
        success: false,
        error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
      });
    }
  };
}

/** Password reset, email verification and session security — mounted under /auth. */
export function createAccountAuthRouter(): Router {
  const router = Router();
  const emailLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: 'Too many requests. Please try again later.'
  });
  const tokenLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: 'Too many attempts. Please try again later.'
  });

  router.post(
    '/forgot-password',
    emailLimiter,
    handle(forgotPasswordSchema, async (_req, _res, body) => {
      await svc.forgotPassword(body.email);
      return { message: 'If an account exists for that email, a reset link is on its way.' };
    })
  );
  router.post(
    '/reset-password',
    tokenLimiter,
    handle(resetPasswordSchema, async (_req, res, body) => {
      await svc.resetPassword(body.token, body.password);
      clearAuthCookies(res);
      return { message: 'Password updated. Please sign in.' };
    })
  );
  router.post(
    '/verify-email',
    tokenLimiter,
    handle(verifyEmailSchema, async (_req, _res, body) => {
      await svc.verifyEmail(body.token);
      return { message: 'Email confirmed.' };
    })
  );
  router.post(
    '/resend-verification',
    requireAuth,
    emailLimiter,
    handle(null, async (req) => {
      await svc.sendVerification(req.user!.id);
      return { message: 'Verification email sent.' };
    })
  );
  router.post(
    '/change-password',
    requireAuth,
    tokenLimiter,
    handle(changePasswordSchema, async (req, res, body) => {
      const user = await svc.changePassword(req.user!.id, body.currentPassword, body.newPassword);
      // Every session was revoked; keep this browser signed in with a fresh one.
      const session = await authService.createSession(user);
      setAuthCookies(res, session.accessToken, session.refreshToken);
      return { user: session.user, message: 'Password changed. Other devices were signed out.' };
    })
  );
  router.post(
    '/logout-all',
    requireAuth,
    handle(null, async (req, res) => {
      const revoked = await svc.revokeAllSessions(req.user!.id);
      clearAuthCookies(res);
      return { revoked };
    })
  );
  return router;
}

/** Profile editing — mounted under /account. */
export function createAccountRouter(): Router {
  const router = Router();
  router.use(requireAuth);
  router.patch(
    '/profile',
    handle(updateProfileSchema, async (req, _res, body) => ({
      user: await svc.updateProfile(req.user!.id, body)
    }))
  );
  router.put(
    '/avatar',
    createRateLimiter({ windowMs: 60 * 60 * 1000, max: 20, message: 'Too many avatar uploads.' }),
    express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: AVATAR_MAX_BYTES }),
    handle(null, async (req) => {
      if (!Buffer.isBuffer(req.body))
        throw new StreamError(415, 'INVALID_IMAGE', 'Send a PNG, JPEG or WebP image');
      return { user: await svc.setAvatar(req.user!.id, new Uint8Array(req.body)) };
    })
  );
  router.delete(
    '/avatar',
    handle(null, async (req) => ({ user: await svc.removeAvatar(req.user!.id) }))
  );
  router.delete(
    '/',
    handle(null, async (req, res) => {
      // Account deletion: cascades to streams, chat, follows, recordings rows.
      await prisma.user.delete({ where: { id: req.user!.id } });
      clearAuthCookies(res);
      return { deleted: true };
    })
  );
  return router;
}
