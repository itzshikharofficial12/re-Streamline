import express, { Router } from 'express';
import { streamsController as c } from './streams.controller.js';
import { THUMBNAIL_MAX_BYTES } from './streams.service.js';
import { optionalAuth, requireAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';

/** /streams — CRUD + discovery listing */
export function createStreamsRouter(): Router {
  const router = Router();

  router.get('/', optionalAuth, (req, res) => c.list(req, res));
  router.post('/', requireAuth, (req, res) => c.create(req, res));
  // Must be registered before '/:id'
  router.get('/me', requireAuth, (req, res) => c.listMine(req, res));
  router.get('/:id', optionalAuth, (req, res) => c.get(req, res));
  router.patch('/:id', requireAuth, (req, res) => c.update(req, res));
  router.delete('/:id', requireAuth, (req, res) => c.remove(req, res));
  router.put(
    '/:id/thumbnail',
    requireAuth,
    createRateLimiter({
      windowMs: 60 * 60 * 1000,
      max: 30,
      message: 'Too many thumbnail uploads.'
    }),
    express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: THUMBNAIL_MAX_BYTES }),
    (req, res) => c.setThumbnail(req, res)
  );
  router.delete('/:id/thumbnail', requireAuth, (req, res) => c.removeThumbnail(req, res));
  // Viewers ping every ~10s (6/min). Many viewers can share one public IP (campus, office,
  // mobile carrier NAT), so the per-IP limit must allow a sizeable audience: the default
  // 600/min ≈ 100 viewers per IP per stream. Configurable via HEARTBEAT_RATE_LIMIT.
  const heartbeatLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: Number(process.env.HEARTBEAT_RATE_LIMIT || 600),
    message: 'Too many heartbeats.'
  });
  router.post('/:id/viewers/heartbeat', heartbeatLimiter, optionalAuth, (req, res) =>
    c.heartbeat(req, res)
  );
  router.post('/:id/go-live', requireAuth, (req, res) => c.goLive(req, res));
  router.post('/:id/end', requireAuth, (req, res) => c.end(req, res));

  return router;
}

/** /stream-key — the signed-in creator's publishing key */
export function createStreamKeyRouter(): Router {
  const router = Router();
  const rotateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many key rotations. Please try again later.'
  });

  router.get('/', requireAuth, (req, res) => c.getKey(req, res));
  router.post('/rotate', requireAuth, rotateLimiter, (req, res) => c.rotateKey(req, res));

  return router;
}

/** /categories — public list */
export function createCategoriesRouter(): Router {
  const router = Router();
  router.get('/', (req, res) => c.categories(req, res));
  return router;
}
