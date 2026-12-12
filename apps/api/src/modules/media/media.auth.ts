import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { Router } from 'express';
import { prisma } from '@streamline/database';
import { verifyPublishToken } from '@streamline/auth';
import { config } from '../../config/env.js';
import { hashStreamKey } from '../streams/streams.service.js';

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
export async function authorizePublish(body: MediaAuthRequest): Promise<boolean> {
  const match = PUBLISH_PATH.exec(body.path ?? '');
  const credential = body.token || body.password;
  if (!match || !credential) return false;
  const username = match[1];

  let userId: string | null = null;
  let streamId: string | null = null;

  if (credential.split('.').length === 3) {
    try {
      const payload = await verifyPublishToken(credential, {
        secret: config.jwt.secret,
        issuer: config.jwt.issuer
      });
      userId = payload.sub;
      streamId = payload.streamId;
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
      ...(streamId ? { id: streamId } : {}),
      status: { in: ['STARTING', 'LIVE'] },
      user: { username }
    },
    select: { id: true }
  });
  return stream !== null;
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
      // Reads (HLS/WebRTC playback) are excluded from HTTP auth in mediamtx.yml; any other
      // non-publish action reaching here is denied.
      const allowed = body.action === 'publish' && (await authorizePublish(body));
      res.status(allowed ? 200 : 401).end();
    } catch (err) {
      console.error('[MediaAuth] error:', err instanceof Error ? err.message : err);
      res.status(500).end();
    }
  });

  return router;
}
