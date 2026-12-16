import { Router } from 'express';
import { usersController as c } from './users.controller.js';
import { optionalAuth, requireAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';

/** /users — public channels and follows */
export function createUsersRouter(): Router {
  const router = Router();
  const followLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    message: 'Too many follow requests. Please slow down.'
  });

  // Registered before '/:username' ("me" is shorter than the 3-character username minimum).
  router.get('/me/following', requireAuth, (req, res) => c.following(req, res));
  router.get('/:username', optionalAuth, (req, res) => c.channel(req, res));
  router.get('/:username/likes', optionalAuth, (req, res) => c.likes(req, res));
  router.put('/:username/follow', requireAuth, followLimiter, (req, res) => c.follow(req, res));
  router.patch('/:username/follow', requireAuth, followLimiter, (req, res) =>
    c.setNotify(req, res)
  );
  router.delete('/:username/follow', requireAuth, followLimiter, (req, res) =>
    c.unfollow(req, res)
  );

  return router;
}
