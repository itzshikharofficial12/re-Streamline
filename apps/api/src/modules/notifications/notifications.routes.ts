import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { notificationsService as svc } from './notifications.service.js';
import { reportError } from '../../lib/monitoring.js';

const internalError = (res: import('express').Response, err: unknown) => {
  reportError(err, '[Notifications]');
  res.status(500).json({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
  });
};

/** /notifications — the signed-in user's notifications */
export function createNotificationsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res) => {
    try {
      res.json({ success: true, data: await svc.list(req.user!.id) });
    } catch (err) {
      internalError(res, err);
    }
  });
  router.get('/unread-count', async (req, res) => {
    try {
      res.json({ success: true, data: { unread: await svc.unreadCount(req.user!.id) } });
    } catch (err) {
      internalError(res, err);
    }
  });
  router.post('/read-all', async (req, res) => {
    try {
      res.json({ success: true, data: { updated: await svc.markAllRead(req.user!.id) } });
    } catch (err) {
      internalError(res, err);
    }
  });
  router.post('/:id/read', async (req, res) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return void res.status(404).end();
    try {
      await svc.markRead(req.user!.id, req.params.id);
      res.json({ success: true, data: {} });
    } catch (err) {
      internalError(res, err);
    }
  });
  return router;
}
