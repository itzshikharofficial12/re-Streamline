import type { Request, Response } from 'express';
import {
  createStreamSchema,
  goLiveSchema,
  listStreamsQuerySchema,
  updateStreamSchema,
  viewerHeartbeatSchema
} from '@streamline/validation';
import { streamsService, StreamError } from './streams.service.js';
import { reportError } from '../../lib/monitoring.js';

function fail(res: Response, err: unknown, ctx: string): void {
  if (err instanceof StreamError) {
    res
      .status(err.status)
      .json({ success: false, error: { code: err.code, message: err.message } });
    return;
  }
  reportError(err, `[StreamsController.${ctx}] Unexpected error`);
  res.status(500).json({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
  });
}

function invalid(res: Response, error: { format: () => unknown }): void {
  res.status(400).json({
    success: false,
    error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details: error.format() }
  });
}

export class StreamsController {
  async create(req: Request, res: Response): Promise<void> {
    const parsed = createStreamSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error);
    try {
      const stream = await streamsService.create(req.user!.id, parsed.data);
      res.status(201).json({ success: true, data: { stream } });
    } catch (err) {
      fail(res, err, 'create');
    }
  }

  async list(req: Request, res: Response): Promise<void> {
    const parsed = listStreamsQuerySchema.safeParse(req.query);
    if (!parsed.success) return invalid(res, parsed.error);
    if (parsed.data.following && !req.user) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHENTICATED', message: 'Sign in to see streams from people you follow' }
      });
      return;
    }
    try {
      res.json({ success: true, data: await streamsService.listPublic(parsed.data, req.user?.id) });
    } catch (err) {
      fail(res, err, 'list');
    }
  }

  async listMine(req: Request, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: { streams: await streamsService.listMine(req.user!.id) } });
    } catch (err) {
      fail(res, err, 'listMine');
    }
  }

  async get(req: Request, res: Response): Promise<void> {
    try {
      const stream = await streamsService.getVisible(req.params.id, req.user?.id);
      res.json({ success: true, data: { stream } });
    } catch (err) {
      fail(res, err, 'get');
    }
  }

  async update(req: Request, res: Response): Promise<void> {
    const parsed = updateStreamSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error);
    try {
      const stream = await streamsService.update(req.params.id, req.user!.id, parsed.data);
      res.json({ success: true, data: { stream } });
    } catch (err) {
      fail(res, err, 'update');
    }
  }

  async remove(req: Request, res: Response): Promise<void> {
    try {
      await streamsService.remove(req.params.id, req.user!.id);
      res.status(204).end();
    } catch (err) {
      fail(res, err, 'remove');
    }
  }

  async setThumbnail(req: Request, res: Response): Promise<void> {
    if (!Buffer.isBuffer(req.body) || req.body.byteLength === 0) {
      res.status(415).json({
        success: false,
        error: { code: 'INVALID_IMAGE', message: 'Send a PNG, JPEG or WebP image' }
      });
      return;
    }
    try {
      const stream = await streamsService.setThumbnail(
        req.params.id,
        req.user!.id,
        new Uint8Array(req.body)
      );
      res.json({ success: true, data: { stream } });
    } catch (err) {
      fail(res, err, 'setThumbnail');
    }
  }

  async removeThumbnail(req: Request, res: Response): Promise<void> {
    try {
      const stream = await streamsService.removeThumbnail(req.params.id, req.user!.id);
      res.json({ success: true, data: { stream } });
    } catch (err) {
      fail(res, err, 'removeThumbnail');
    }
  }

  async heartbeat(req: Request, res: Response): Promise<void> {
    const parsed = viewerHeartbeatSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error);
    // Signed-in viewers count once across tabs/devices; anonymous viewers count per tab.
    const viewerKey = req.user ? `u:${req.user.id}` : `a:${parsed.data.clientId}`;
    try {
      const viewerCount = await streamsService.heartbeat(req.params.id, viewerKey, req.user?.id);
      res.json({ success: true, data: { viewerCount } });
    } catch (err) {
      fail(res, err, 'heartbeat');
    }
  }

  async goLive(req: Request, res: Response): Promise<void> {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const parsed = goLiveSchema.safeParse(req.body ?? {});
      if (!parsed.success) return invalid(res, parsed.error);
      res.json({
        success: true,
        data: await streamsService.goLive(req.params.id, req.user!.id, parsed.data)
      });
    } catch (err) {
      fail(res, err, 'goLive');
    }
  }

  async end(req: Request, res: Response): Promise<void> {
    try {
      const stream = await streamsService.end(req.params.id, req.user!.id);
      res.json({ success: true, data: { stream } });
    } catch (err) {
      fail(res, err, 'end');
    }
  }

  async getKey(req: Request, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: await streamsService.getKeyInfo(req.user!.id) });
    } catch (err) {
      fail(res, err, 'getKey');
    }
  }

  async rotateKey(req: Request, res: Response): Promise<void> {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({ success: true, data: await streamsService.rotateKey(req.user!.id) });
    } catch (err) {
      fail(res, err, 'rotateKey');
    }
  }

  async categories(_req: Request, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: { categories: await streamsService.listCategories() } });
    } catch (err) {
      fail(res, err, 'categories');
    }
  }
}

export const streamsController = new StreamsController();
