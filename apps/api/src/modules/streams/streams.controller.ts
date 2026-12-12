import type { Request, Response } from 'express';
import {
  createStreamSchema,
  listStreamsQuerySchema,
  updateStreamSchema
} from '@streamline/validation';
import { streamsService, StreamError } from './streams.service.js';

function fail(res: Response, err: unknown, ctx: string): void {
  if (err instanceof StreamError) {
    res
      .status(err.status)
      .json({ success: false, error: { code: err.code, message: err.message } });
    return;
  }
  console.error(
    `[StreamsController.${ctx}] Unexpected error:`,
    err instanceof Error ? err.message : err
  );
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
    try {
      res.json({ success: true, data: await streamsService.listPublic(parsed.data) });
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

  async goLive(req: Request, res: Response): Promise<void> {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, data: await streamsService.goLive(req.params.id, req.user!.id) });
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
