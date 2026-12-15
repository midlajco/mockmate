import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { ensureDatabaseConnected, getDatabaseConnectionState } from './config/database.js';
import { getEnv, getExternalReadiness } from './config/env.js';
import { createAssessmentRouter } from './routes/assessment.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createDeveloperRouter } from './routes/developer.routes.js';
import { createReportRouter } from './routes/report.routes.js';
import { createStudentRouter } from './routes/student.routes.js';
import { HttpError } from './services/auth.service.js';

function getAllowedCorsOrigins(frontendOrigin: string): Set<string> {
  const origins = new Set(
    frontendOrigin
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  );

  for (const vercelHost of [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]) {
    if (vercelHost) {
      origins.add(`https://${vercelHost}`);
    }
  }

  return origins;
}

export function createApp(): express.Express {
  const app = express();
  const env = getEnv();
  const allowedOrigins = getAllowedCorsOrigins(env.FRONTEND_ORIGIN);

  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // In serverless environments (e.g. Vercel), establish/reuse MongoDB connection lazily per request.
  app.use(async (_req: Request, _res: Response, next: NextFunction) => {
    if (env.MONGODB_URI && getDatabaseConnectionState() !== 'connected') {
      try {
        await ensureDatabaseConnected(env.MONGODB_URI);
      } catch (err) {
        console.error(
          '[Database] Lazy connection failed:',
          err instanceof Error ? err.message : err
        );
      }
    }
    next();
  });

  app.get('/api/v1/health', (_req: Request, res: Response) => {
    const dbState = getDatabaseConnectionState();
    const readiness = getExternalReadiness(env);

    res.status(200).json({
      status: 'ok',
      service: 'mockmate-backend',
      environment: env.NODE_ENV,
      databaseState: dbState,
      readiness,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1/auth', createAuthRouter());
  app.use('/api/v1/student', createStudentRouter());
  app.use('/api/v1/assessments', createAssessmentRouter());
  app.use('/api/v1/reports', createReportRouter());
  app.use('/api/v1/developer', createDeveloperRouter());

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Route not found' });
  });

  // Centralized safe error handler (never leaks stack traces or secrets in production)
  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.statusCode).json({
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.details ? { details: err.details } : {}),
      });
      return;
    }

    if (err.type === 'entity.parse.failed' || err.status === 400) {
      res.status(400).json({
        error: 'Malformed JSON request body.',
        code: 'INVALID_JSON',
      });
      return;
    }

    if (env.NODE_ENV !== 'production') {
      console.error('[Unhandled Error]', err);
    }
    res.status(500).json({
      error: 'An unexpected server error occurred.',
    });
  });

  return app;
}
