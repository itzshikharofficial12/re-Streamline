import type { NextFunction, Request, Response } from 'express';
import { isStaff } from '@streamline/types';
import { getPlatformSettings } from '../lib/platform.js';
import { optionalAuth } from './auth.js';

/** Paths that keep working during maintenance (sign-in, internal media hooks, admin). */
const ALLOW = [
  /^\/auth\/(login|logout|refresh|me|suspension)/,
  /^\/internal\//,
  /^\/admin\//,
  /^\/platform\//,
  /^\/health$/
];

/**
 * Maintenance mode: non-staff can still read, but writes (going live, chatting via the API,
 * uploads, sign-ups) get 503 until staff turn it off.
 */
export async function maintenanceGuard(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (ALLOW.some((re) => re.test(req.path))) return next();
  let settings;
  try {
    settings = await getPlatformSettings();
  } catch {
    return next();
  }
  if (!settings.maintenanceMode) return next();
  await new Promise<void>((resolve) => void optionalAuth(req, res, () => resolve()));
  if (isStaff(req.user?.role)) return next();
  res.status(503).json({
    success: false,
    error: {
      code: 'MAINTENANCE',
      message:
        settings.maintenanceMessage || 'StreamLine is under maintenance. Please try again soon.'
    }
  });
}
