import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { Router } from 'express';
import { prisma } from '@streamline/database';
import { verifyPublishToken } from '@streamline/auth';
import { config } from '../../config/env.js';
import { hashStreamKey } from '../streams/streams.service.js';
import { recordingCompleteSchema, usernameSchema } from '@streamline/validation';
import { recordingsService } from '../recordings/recordings.service.js';
import { mediaMtx } from './mediamtx.client.js';
import { onRecordingReady } from '../notifications/notifications.service.js';
import { reportError } from '../../lib/monitoring.js';

/** Publishing happens on `live/<username>`; viewers read the same path over HLS. */
export const PUBLISH_PATH = /^live\/([a-z0-9_]{3,30})$/;

interface MediaAuthRequest {
  user?: string;
  password?: string;
  token?: string;
  action?: string;
  path?: string;
  protocol?: string;
}

function secretMatches(provided: unknown): boolean {
  if (typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(config.media.authSecret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Decides whether a publisher may push to `path`.
 * Accepts either the creator's long-lived stream key (OBS / RTMP) or a short-lived
 * publish token issued by "go live" (browser / WHIP). In both cases the creator must
 * have explicitly gone live (a STARTING or LIVE stream) and the path must be their own.
 */
/** `publishSession` value while an encoder (OBS, stream key) owns the broadcast. */
export const ENCODER_SESSION = 'key';

export async function authorizePublish(
  body: MediaAuthRequest,
  deps: { isPublishing: (path: string) => Promise<boolean> } = {
    isPublishing: (path) => mediaMtx.isPublishing(path)
  }
): Promise<boolean> {
  const match = PUBLISH_PATH.exec(body.path ?? '');
  const credential = body.token || body.password;
  if (!match || !credential) return false;
  const username = match[1];

  let userId: string | null = null;
  let streamId: string | null = null;
  let session: string | null = null;

  if (credential.split('.').length === 3) {
    try {
      const payload = await verifyPublishToken(credential, {
        secret: config.jwt.secret,
        issuer: config.jwt.issuer
      });
      userId = payload.sub;
      streamId = payload.streamId;
      session = payload.session ?? null;
    } catch {
      return false;
    }
  } else {
    const key = await prisma.streamKey.findUnique({
      where: { keyHash: hashStreamKey(credential) }
    });
    if (!key) return false;
    userId = key.userId;
    await prisma.streamKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  }

  const stream = await prisma.stream.findFirst({
    where: {
      userId,
      user: { username, suspendedAt: null },
      ...(streamId ? { id: streamId } : {}),
      status: { in: ['STARTING', 'LIVE'] }
    },
    select: { id: true, publishSession: true }
  });
  if (!stream) return false;

  if (streamId) {
    // Browser token: only the tab that currently owns the broadcast may publish. A replaced
    // tab's token is refused, so it cannot reconnect and kick the new publisher off.
    return !stream.publishSession || !session || session === stream.publishSession;
  }
  // Stream key (encoder): it may not knock a live browser broadcast off; the creator ends it
  // or takes over from the Studio. Otherwise the encoder becomes the broadcast's owner.
  if (stream.publishSession && stream.publishSession !== ENCODER_SESSION) {
    const live = await deps.isPublishing(`live/${username}`).catch(() => false);
    if (live) return false;
  }
  if (stream.publishSession !== ENCODER_SESSION) {
    await prisma.stream.update({
      where: { id: stream.id },
      data: { publishSession: ENCODER_SESSION }
    });
  }
  return true;
}

/** Short cache so HLS passthrough requests don't each hit the database. */
const readCache = new Map<string, { allowed: boolean; at: number }>();
const READ_CACHE_MS = 10_000;

/**
 * Decides whether a viewer may read `path` directly from MediaMTX (single-quality HLS
 * passthrough or WebRTC). RTSP is only reachable inside the Docker network (the
 * transcoder), so it is always allowed. Over HLS/WebRTC, a channel's path is readable
 * unless its current broadcast is PRIVATE — private streams are only playable through
 * the signed multi-quality origin.
 */
export async function authorizeRead(body: MediaAuthRequest): Promise<boolean> {
  if (body.protocol === 'rtsp') return true;
  const match = PUBLISH_PATH.exec(body.path ?? '');
  if (!match) return false;
  const username = match[1];
  const cached = readCache.get(username);
  if (cached && Date.now() - cached.at < READ_CACHE_MS) return cached.allowed;
  const privateLive = await prisma.stream.findFirst({
    where: { user: { username }, status: { in: ['STARTING', 'LIVE'] }, visibility: 'PRIVATE' },
    select: { id: true }
  });
  const allowed = privateLive === null;
  readCache.set(username, { allowed, at: Date.now() });
  if (readCache.size > 5000) readCache.clear();
  return allowed;
}

/** Callback target for MediaMTX `authMethod: http`. Not part of the public API. */
export function createMediaAuthRouter(): Router {
  const router = Router();

  router.post('/auth', async (req: Request, res: Response) => {
    if (!secretMatches(req.query.secret)) {
      res.status(401).end();
      return;
    }
    const body = (req.body ?? {}) as MediaAuthRequest;
    try {
      const allowed =
        body.action === 'publish'
          ? await authorizePublish(body)
          : body.action === 'read'
            ? await authorizeRead(body)
            : false;
      res.status(allowed ? 200 : 401).end();
    } catch (err) {
      reportError(err, '[MediaAuth] error');
      res.status(500).end();
    }
  });

  // ---- recordings (called by the transcoder, ADR-0007) ---------------------

  router.post('/recordings/start', async (req: Request, res: Response) => {
    if (!secretMatches(req.query.secret)) return void res.status(401).end();
    const username = usernameSchema.safeParse(req.body?.username);
    if (!username.success) return void res.status(400).end();
    try {
      const recordingId = await recordingsService.startForUser(username.data);
      if (!recordingId) return void res.status(409).json({ success: false });
      res.json({ success: true, data: { recordingId } });
    } catch (err) {
      reportError(err, '[MediaAuth] recording start failed');
      res.status(500).end();
    }
  });

  router.post('/recordings/:id/complete', async (req: Request, res: Response) => {
    if (!secretMatches(req.query.secret)) return void res.status(401).end();
    const stats = recordingCompleteSchema.safeParse(req.body);
    if (!stats.success || !/^[0-9a-f-]{36}$/i.test(req.params.id))
      return void res.status(400).end();
    try {
      const { result, recording } = await recordingsService.complete(req.params.id, stats.data);
      if (result === 'gone') return void res.status(404).end();
      if (result === 'still-live') return void res.status(409).end();
      if (recording?.status === 'READY') await onRecordingReady(recording).catch(() => undefined);
      res.json({ success: true, data: { recording } });
    } catch (err) {
      reportError(err, '[MediaAuth] recording complete failed');
      res.status(500).end();
    }
  });

  return router;
}
