import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { getDatabaseConnectionState } from './config/database.js';
import { getEnv, getExternalReadiness } from './config/env.js';
import { createAssessmentRouter } from './routes/assessment.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createReportRouter } from './routes/report.routes.js';
import { createStudentRouter } from './routes/student.routes.js';
import { HttpError } from './services/auth.service.js';

export function createApp(): express.Express {
  const app = express();
  const env = getEnv();

  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_ORIGIN,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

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
