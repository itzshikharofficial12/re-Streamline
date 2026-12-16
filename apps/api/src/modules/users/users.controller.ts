import type { Request, Response } from 'express';
import { followNotifySchema } from '@streamline/validation';
import { usernameSchema } from '@streamline/validation';
import { StreamError } from '../streams/streams.service.js';
import { usersService } from './users.service.js';
import { reportError } from '../../lib/monitoring.js';

function fail(res: Response, err: unknown, ctx: string): void {
  if (err instanceof StreamError) {
    res
      .status(err.status)
      .json({ success: false, error: { code: err.code, message: err.message } });
    return;
  }
  reportError(err, `[UsersController.${ctx}] Unexpected error`);
  res.status(500).json({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
  });
}

/** Validates :username so malformed values are a clean 404, never a query. */
function username(req: Request, res: Response): string | null {
  const parsed = usernameSchema.safeParse(req.params.username);
  if (!parsed.success) {
    res
      .status(404)
      .json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'Channel not found' } });
    return null;
  }
  return parsed.data;
}

export class UsersController {
  async channel(req: Request, res: Response): Promise<void> {
    const name = username(req, res);
    if (!name) return;
    try {
      res.json({ success: true, data: await usersService.getChannel(name, req.user?.id) });
    } catch (err) {
      fail(res, err, 'channel');
    }
  }

  async follow(req: Request, res: Response): Promise<void> {
    const name = username(req, res);
    if (!name) return;
    try {
      res.json({ success: true, data: await usersService.follow(req.user!.id, name) });
    } catch (err) {
      fail(res, err, 'follow');
    }
  }

  async likes(req: Request, res: Response): Promise<void> {
    const name = username(req, res);
    if (!name) return;
    try {
      const limit = Number(req.query.limit) || 24;
      res.json({
        success: true,
        data: { recordings: await usersService.likes(name, req.user?.id, limit) }
      });
    } catch (err) {
      fail(res, err, 'likes');
    }
  }

  async setNotify(req: Request, res: Response): Promise<void> {
    const name = username(req, res);
    if (!name) return;
    const parsed = followNotifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Send { notify: boolean }' }
      });
      return;
    }
    try {
      res.json({
        success: true,
        data: await usersService.setNotify(req.user!.id, name, parsed.data.notify)
      });
    } catch (err) {
      fail(res, err, 'notify');
    }
  }

  async unfollow(req: Request, res: Response): Promise<void> {
    const name = username(req, res);
    if (!name) return;
    try {
      res.json({ success: true, data: await usersService.unfollow(req.user!.id, name) });
    } catch (err) {
      fail(res, err, 'unfollow');
    }
  }

  async following(req: Request, res: Response): Promise<void> {
    try {
      const following = await usersService.listFollowing(req.user!.id);
      res.json({ success: true, data: { following } });
    } catch (err) {
      fail(res, err, 'following');
    }
  }
}

export const usersController = new UsersController();
