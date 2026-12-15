import type { NextFunction, Request, Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { ensureDatabaseConnected, getDatabaseConnectionState } from '../config/database.js';
import { getEnv } from '../config/env.js';
import type { IStudent, IUser } from '../models/index.js';
import {
  clearSessionCookie,
  HttpError,
  SESSION_COOKIE_NAME,
  validateAndRefreshSession,
} from '../services/auth.service.js';

export interface AuthenticatedRequest extends Request {
  auth?: {
    user: IUser;
    student: IStudent;
    sessionId: string;
    isDeveloper: boolean;
  };
}

export function createLoginRateLimiter() {
  const env = getEnv();
  return rateLimit({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    max: Math.max(env.AUTH_RATE_LIMIT_MAX_ATTEMPTS * 3, 15),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many login requests from this network. Please wait and try again.',
    },
  });
}

export async function requireDatabaseConnected(
  _req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  if (getDatabaseConnectionState() !== 'connected') {
    const env = getEnv();
    if (env.MONGODB_URI) {
      try {
        await ensureDatabaseConnected(env.MONGODB_URI);
      } catch (err) {
        console.error(
          '[Database] Reconnect attempt failed:',
          err instanceof Error ? err.message : err
        );
      }
    }
  }

  if (getDatabaseConnectionState() !== 'connected') {
    next(
      new HttpError(
        503,
        'Database service is currently unavailable. Please try again shortly.',
        'DATABASE_UNAVAILABLE'
      )
    );
    return;
  }
  next();
}

export async function requireAuthenticatedStudent(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!rawToken) {
      throw new HttpError(401, 'Authentication required.', 'UNAUTHORIZED');
    }

    const context = await validateAndRefreshSession(rawToken);
    if (!context) {
      clearSessionCookie(res);
      throw new HttpError(
        401,
        'Your session has expired or was signed in on another device.',
        'SESSION_INVALID'
      );
    }

    req.auth = context;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireDeveloperAccess(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): void {
  if (!req.auth?.isDeveloper) {
    next(
      new HttpError(
        403,
        'Developer privileges are required for this action.',
        'FORBIDDEN_DEVELOPER_ONLY'
      )
    );
    return;
  }
  next();
}
