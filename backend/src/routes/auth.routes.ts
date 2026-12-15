import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  type AuthenticatedRequest,
  createLoginRateLimiter,
  requireAuthenticatedStudent,
  requireDatabaseConnected,
} from '../middleware/auth.middleware.js';
import {
  clearSessionCookie,
  getSessionCookieOptions,
  HttpError,
  loginStudentWithBridgeonId,
  revokeSessionByRawToken,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';

const loginSchema = z.object({
  bridgeonId: z
    .string()
    .trim()
    .min(3, 'Bridgeon ID is required')
    .max(64, 'Bridgeon ID is too long'),
  password: z.string().min(1, 'Password is required').max(128, 'Password is too long'),
});

export function createAuthRouter(): Router {
  const router = Router();
  const loginLimiter = createLoginRateLimiter();

  router.post(
    '/login',
    loginLimiter,
    requireDatabaseConnected,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = loginSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(
            400,
            parsed.error.issues[0]?.message ?? 'Invalid login credentials format.',
            'VALIDATION_ERROR'
          );
        }

        const result = await loginStudentWithBridgeonId(
          parsed.data.bridgeonId,
          parsed.data.password,
          req.get('user-agent')
        );

        res.cookie(
          SESSION_COOKIE_NAME,
          result.rawToken,
          getSessionCookieOptions(result.maxAgeMs)
        );

        res.status(200).json({
          user: result.user,
          student: result.student,
          sessionExpiresAt: result.expiresAt.toISOString(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/logout',
    requireDatabaseConnected,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
        if (rawToken) {
          await revokeSessionByRawToken(rawToken);
        }
        clearSessionCookie(res);
        res.status(200).json({ message: 'Logged out successfully.' });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/me',
    requireDatabaseConnected,
    requireAuthenticatedStudent,
    (req: AuthenticatedRequest, res: Response) => {
      const { user, student, isDeveloper } = req.auth!;
      res.status(200).json({
        user: {
          id: String(user._id),
          bridgeonId: user.bridgeonId,
          role: user.role,
          isDeveloper,
        },
        student: {
          id: String(student._id),
          name: student.name,
          bridgeonId: student.bridgeonId,
          grade: student.grade,
          currentSprintId: String(student.currentSprintId),
        },
      });
    }
  );

  return router;
}
