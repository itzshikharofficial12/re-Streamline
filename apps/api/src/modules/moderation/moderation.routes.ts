import { Router, type Request, type Response } from 'express';
import { banRequestSchema, chatSettingsSchema, usernameSchema } from '@streamline/validation';
import { requireAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { StreamError } from '../streams/streams.service.js';
import { moderationService as svc } from './moderation.service.js';
import { reportError } from '../../lib/monitoring.js';

function fail(res: Response, err: unknown): void {
  if (err instanceof StreamError) {
    res
      .status(err.status)
      .json({ success: false, error: { code: err.code, message: err.message } });
    return;
  }
  reportError(err, '[Moderation] Unexpected error');
  res.status(500).json({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
  });
}

const invalid = (res: Response, details: unknown) =>
  res.status(400).json({
    success: false,
    error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details }
  });

/** Wraps a handler: validates `:username` when present and maps errors. */
function route(fn: (req: Request, channelId: string, username?: string) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    let username: string | undefined;
    if (req.params.username !== undefined) {
      const parsed = usernameSchema.safeParse(req.params.username);
      if (!parsed.success) {
        res
          .status(404)
          .json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
        return;
      }
      username = parsed.data;
    }
    try {
      res.json({ success: true, data: await fn(req, req.user!.id, username) });
    } catch (err) {
      fail(res, err);
    }
  };
}

/** /moderation — the signed-in creator moderates their own channel. */
export function createModerationRouter(): Router {
  const router = Router();
  router.use(requireAuth);
  router.use(
    createRateLimiter({ windowMs: 60 * 1000, max: 60, message: 'Too many moderation requests.' })
  );

  router.get(
    '/settings',
    route((_req, channelId) => svc.getSettings(channelId))
  );
  router.patch('/settings', (req, res) => {
    const parsed = chatSettingsSchema.safeParse(req.body);
    if (!parsed.success) return void invalid(res, parsed.error.format());
    return route((_r, channelId) => svc.updateSettings(channelId, parsed.data))(req, res);
  });

  router.get(
    '/moderators',
    route(async (_req, channelId) => ({ moderators: await svc.listModerators(channelId) }))
  );
  router.put(
    '/moderators/:username',
    route(async (_req, channelId, username) => ({
      moderators: await svc.addModerator(channelId, username!)
    }))
  );
  router.delete(
    '/moderators/:username',
    route(async (_req, channelId, username) => ({
      moderators: await svc.removeModerator(channelId, username!)
    }))
  );

  router.get(
    '/bans',
    route(async (_req, channelId) => ({ bans: await svc.listBans(channelId) }))
  );
  router.post('/bans', (req, res) => {
    const parsed = banRequestSchema.safeParse(req.body);
    if (!parsed.success) return void invalid(res, parsed.error.format());
    return route(async (_r, channelId) => ({ bans: await svc.ban(channelId, parsed.data) }))(
      req,
      res
    );
  });
  router.delete(
    '/bans/:username',
    route(async (_req, channelId, username) => ({ bans: await svc.unban(channelId, username!) }))
  );

  return router;
}
