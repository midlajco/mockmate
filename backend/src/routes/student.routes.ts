import { Router, type NextFunction, type Response } from 'express';
import { z } from 'zod';
import {
  type AuthenticatedRequest,
  requireAuthenticatedStudent,
  requireDatabaseConnected,
} from '../middleware/auth.middleware.js';
import { HttpError } from '../services/auth.service.js';
import {
  getStudentDashboardData,
  listAvailableSprintsForStudent,
  selectSprintForStudent,
  startNewAssessmentCycle,
} from '../services/student.service.js';

export function createStudentRouter(): Router {
  const router = Router();

  router.use(requireDatabaseConnected, requireAuthenticatedStudent);

  router.get(
    '/dashboard',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const dashboard = await getStudentDashboardData(req.auth!.student);
        res.status(200).json(dashboard);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/cycles/start-new',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const result = await startNewAssessmentCycle(req.auth!.student);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/sprints',
    async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const sprints = await listAvailableSprintsForStudent();
        res.status(200).json({ sprints });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/select-sprint',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const schema = z.object({ sprintId: z.string().min(1, 'sprintId is required.') });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(
            400,
            parsed.error.issues[0]?.message ?? 'Invalid sprint selection.',
            'VALIDATION_ERROR'
          );
        }

        const dashboard = await selectSprintForStudent(
          req.auth!.student,
          parsed.data.sprintId
        );
        res.status(200).json(dashboard);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
