import { Router, type NextFunction, type Response } from 'express';
import {
  type AuthenticatedRequest,
  requireAuthenticatedStudent,
  requireDatabaseConnected,
} from '../middleware/auth.middleware.js';
import {
  getStudentDashboardData,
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

  return router;
}
