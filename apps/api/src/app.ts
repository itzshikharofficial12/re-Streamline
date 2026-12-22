import express, { type Request, type Response } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import type { HealthResponse } from '@streamline/types';
import { config } from './config/env.js';
import { csrfProtection } from './middleware/csrf.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createMediaAuthRouter } from './modules/media/media.auth.js';
import {
  createCategoriesRouter,
  createStreamKeyRouter,
  createStreamsRouter
} from './modules/streams/streams.routes.js';
import { createUsersRouter } from './modules/users/users.routes.js';
import { createAccountAuthRouter, createAccountRouter } from './modules/account/account.routes.js';
import { errorHandler, notFoundHandler, requestLogger } from './middleware/observability.js';
import {
  createAdminRouter,
  createPlatformRouter,
  createReportsRouter
} from './modules/admin/admin.routes.js';
import { maintenanceGuard } from './middleware/maintenance.js';
import { createModerationRouter } from './modules/moderation/moderation.routes.js';
import { createRecordingsRouter } from './modules/recordings/recordings.routes.js';
import { createAnalyticsRouter } from './modules/analytics/analytics.routes.js';
import { createNotificationsRouter } from './modules/notifications/notifications.routes.js';
import { docsHtml, openApiDocument } from './openapi.js';
import { createWaitlistRouter } from './modules/waitlist/waitlist.routes.js';

export function createApp(): express.Application {
  const app = express();
  app.disable('x-powered-by');
  // Client IP (`req.ip`) honours X-Forwarded-For only from trusted proxies (config.trustProxy).
  app.set('trust proxy', config.trustProxy);
  app.use(requestLogger);

  // Configure strict CORS with credentials
  app.use(
    cors({
      origin: config.frontendUrl,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id']
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  // CSRF protection for state-changing browser requests
  app.use(csrfProtection);

  app.get('/', (_req: Request, res: Response) => {
    res.json({
      name: 'Streamline API',
      version: '0.0.1',
      status: 'operational',
      endpoints: {
        health: '/health',
        docs: '/docs',
        openapi: '/openapi.json',
        auth: '/auth',
        waitlist: '/waitlist',
        streams: '/streams',
        streamKey: '/stream-key',
        categories: '/categories',
        users: '/users',
        moderation: '/moderation',
        recordings: '/recordings',
        analytics: '/analytics',
        notifications: '/notifications'
      }
    });
  });

  app.get('/health', (_req: Request, res: Response<HealthResponse>) => {
    res.status(200).json({
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      service: 'api',
      version: '0.0.1',
      environment: process.env.NODE_ENV || 'development'
    });
  });

  app.get('/openapi.json', (_req: Request, res: Response) => {
    res.json(openApiDocument);
  });
  app.get('/docs', (_req: Request, res: Response) => {
    res.type('html').send(docsHtml);
  });

  app.use((req, res, next) => void maintenanceGuard(req, res, next));

  // Mount Routers
  app.use('/platform', createPlatformRouter());
  app.use('/auth', createAuthRouter());
  app.use('/auth', createAccountAuthRouter());
  app.use('/account', createAccountRouter());
  app.use('/reports', createReportsRouter());
  app.use('/admin', createAdminRouter());
  app.use('/internal/media', createMediaAuthRouter());
  app.use('/streams', createStreamsRouter());
  app.use('/stream-key', createStreamKeyRouter());
  app.use('/categories', createCategoriesRouter());
  app.use('/users', createUsersRouter());
  app.use('/moderation', createModerationRouter());
  app.use('/recordings', createRecordingsRouter());
  app.use('/analytics', createAnalyticsRouter());
  app.use('/notifications', createNotificationsRouter());
  app.use('/waitlist', createWaitlistRouter());
  app.use('/api/waitlist', createWaitlistRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
