import { Router, type Request, type Response } from 'express';
import {
  banRequestSchema,
  chatSettingsSchema,
  modLogQuerySchema,
  modNoteSchema,
  resolveUnbanRequestSchema,
  shieldModeSchema,
  unbanRequestSchema,
  usernameSchema,
  warnRequestSchema
} from '@streamline/validation';
import type { UnbanRequestStatus } from '@streamline/types';
import { requireAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { StreamError } from '../streams/streams.service.js';
import { moderationService as svc, type ModContext } from './moderation.service.js';
import { reportError } from '../../lib/monitoring.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

const notFound = (res: Response, code = 'USER_NOT_FOUND', message = 'User not found') =>
  res.status(404).json({ success: false, error: { code, message } });

interface Ctx<B> {
  req: Request;
  ctx: ModContext;
  username?: string;
  id?: string;
  body: B;
}

/**
 * Wraps a handler: resolves the moderation context (`?channel=<username>` for channels you
 * moderate, otherwise your own), validates `:username`, `:id` and the body, and maps errors.
 */
interface Schema<B> {
  safeParse(
    v: unknown
  ): { success: true; data: B } | { success: false; error: { format(): unknown } };
}

function route<B = undefined>(fn: (c: Ctx<B>) => Promise<unknown>, schema?: Schema<B>) {
  return async (req: Request, res: Response) => {
    let username: string | undefined;
    if (req.params.username !== undefined) {
      const parsed = usernameSchema.safeParse(req.params.username);
      if (!parsed.success) return void notFound(res);
      username = parsed.data;
    }
    if (req.params.id !== undefined && !UUID.test(req.params.id)) {
      return void notFound(res, 'NOT_FOUND', 'Not found');
    }
    let body = undefined as B;
    if (schema) {
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void invalid(res, parsed.error.format());
      body = parsed.data;
    }
    const channelParam = typeof req.query.channel === 'string' ? req.query.channel : undefined;
    if (channelParam !== undefined && !usernameSchema.safeParse(channelParam).success) {
      return void notFound(res);
    }
    try {
      const ctx = await svc.context(req.user!.id, channelParam?.toLowerCase());
      res.json({ success: true, data: await fn({ req, ctx, username, id: req.params.id, body }) });
    } catch (err) {
      fail(res, err);
    }
  };
}

/** /moderation — channel moderation by the owner or (with `?channel=`) one of its moderators. */
export function createModerationRouter(): Router {
  const router = Router();
  router.use(requireAuth);
  router.use(
    createRateLimiter({ windowMs: 60 * 1000, max: 120, message: 'Too many moderation requests.' })
  );

  router.get('/channels', async (req, res) => {
    try {
      res.json({ success: true, data: { channels: await svc.channels(req.user!.id) } });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get(
    '/overview',
    route(({ ctx }) => svc.overview(ctx))
  );

  router.get(
    '/settings',
    route(({ ctx }) => svc.getSettings(ctx.channelId))
  );
  router.patch(
    '/settings',
    route(({ ctx, body }) => svc.updateSettings(ctx, body), chatSettingsSchema)
  );
  router.post(
    '/shield',
    route(({ ctx, body }) => svc.setShield(ctx, body.enabled), shieldModeSchema)
  );

  router.get(
    '/moderators',
    route(async ({ ctx }) => ({ moderators: await svc.listModerators(ctx.channelId) }))
  );
  router.put(
    '/moderators/:username',
    route(async ({ ctx, username }) => ({ moderators: await svc.addModerator(ctx, username!) }))
  );
  router.delete(
    '/moderators/:username',
    route(async ({ ctx, username }) => ({ moderators: await svc.removeModerator(ctx, username!) }))
  );

  router.get(
    '/vips',
    route(async ({ ctx }) => ({ vips: await svc.listVips(ctx.channelId) }))
  );
  router.put(
    '/vips/:username',
    route(async ({ ctx, username }) => ({ vips: await svc.addVip(ctx, username!) }))
  );
  router.delete(
    '/vips/:username',
    route(async ({ ctx, username }) => ({ vips: await svc.removeVip(ctx, username!) }))
  );

  router.get(
    '/bans',
    route(async ({ ctx }) => ({ bans: await svc.listBans(ctx.channelId) }))
  );
  router.post(
    '/bans',
    route(async ({ ctx, body }) => ({ bans: await svc.ban(ctx, body) }), banRequestSchema)
  );
  router.delete(
    '/bans/:username',
    route(async ({ ctx, username }) => ({ bans: await svc.unban(ctx, username!) }))
  );

  router.post(
    '/warnings',
    route(async ({ ctx, body }) => {
      await svc.warn(ctx, body);
      return { warned: true };
    }, warnRequestSchema)
  );

  router.get(
    '/held',
    route(async ({ ctx }) => ({ messages: await svc.listHeld(ctx.channelId) }))
  );
  router.post(
    '/held/:id/approve',
    route(async ({ ctx, id }) => {
      await svc.reviewHeld(ctx, id!, true);
      return { approved: true };
    })
  );
  router.post(
    '/held/:id/deny',
    route(async ({ ctx, id }) => {
      await svc.reviewHeld(ctx, id!, false);
      return { approved: false };
    })
  );

  router.get(
    '/unban-requests',
    route(async ({ ctx, req }) => {
      const s = String(req.query.status ?? '').toUpperCase();
      const status = ['PENDING', 'APPROVED', 'DENIED'].includes(s)
        ? (s as UnbanRequestStatus)
        : undefined;
      return { requests: await svc.listUnbanRequests(ctx.channelId, status) };
    })
  );
  router.post(
    '/unban-requests/:id/resolve',
    route(
      async ({ ctx, id, body }) => ({
        request: await svc.resolveUnbanRequest(ctx, id!, body.approve, body.resolution)
      }),
      resolveUnbanRequestSchema
    )
  );

  /** A banned viewer appeals to the channel `:username` (no moderation context needed). */
  router.post(
    '/appeals/:username',
    createRateLimiter({ windowMs: 60 * 60 * 1000, max: 10, message: 'Too many requests.' }),
    async (req, res) => {
      const name = usernameSchema.safeParse(req.params.username);
      if (!name.success) return void notFound(res);
      const parsed = unbanRequestSchema.safeParse(req.body);
      if (!parsed.success) return void invalid(res, parsed.error.format());
      try {
        await svc.requestUnban(req.user!.id, name.data, parsed.data.message);
        res.json({ success: true, data: { requested: true } });
      } catch (err) {
        fail(res, err);
      }
    }
  );

  router.get(
    '/log',
    route(async ({ ctx, req }) => {
      const q = modLogQuerySchema.safeParse(req.query);
      if (!q.success) throw new StreamError(400, 'VALIDATION_ERROR', 'Invalid filters');
      return svc.log(ctx.channelId, q.data);
    })
  );

  router.get(
    '/users/:username',
    route(({ ctx, username }) => svc.userCard(ctx, username!))
  );
  router.post(
    '/users/:username/notes',
    route(async ({ ctx, username, body }) => {
      await svc.addNote(ctx, username!, body.body);
      return svc.userCard(ctx, username!);
    }, modNoteSchema)
  );
  router.delete(
    '/notes/:id',
    route(async ({ ctx, id }) => {
      await svc.deleteNote(ctx, id!);
      return { deleted: true };
    })
  );

  return router;
}
