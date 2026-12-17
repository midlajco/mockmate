import { Router, type NextFunction, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  type AuthenticatedRequest,
  requireAuthenticatedStudent,
  requireDatabaseConnected,
} from '../middleware/auth.middleware.js';
import {
  createLiveTokenForAssessment,
  endAssessmentEarlyAndEvaluate,
  finalizeAssessment,
  getActiveAssessmentForStudent,
  getAssessmentByIdForStudent,
  resumePausedAssessment,
  saveLiveInterviewTurn,
  skipPracticalStage,
  startOrResumeAssessment,
  startPracticalStage,
  submitPracticalAnswer,
  submitPracticalGitRepo,
  submitTheoryAnswer,
  uploadPracticalZip,
} from '../services/assessment.service.js';
import { HttpError } from '../services/auth.service.js';
import { MAX_ZIP_UPLOAD_BYTES } from '../services/zip-inspector.service.js';

const answerPayloadSchema = z.object({
  transcriptText: z
    .string()
    .trim()
    .min(1, 'Answer text cannot be empty.')
    .max(12000, 'Answer text exceeds maximum allowed length.'),
  inputMode: z.enum(['voice', 'text_fallback_after_stt_failure']),
  voiceRetryCount: z.union([z.literal(0), z.literal(1)]).default(0),
  sttFailureReason: z.string().max(500).optional(),
});

const zipUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_ZIP_UPLOAD_BYTES,
    files: 1,
  },
});

export function createAssessmentRouter(): Router {
  const router = Router();

  router.use(requireDatabaseConnected, requireAuthenticatedStudent);

  router.get(
    '/active',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const active = await getActiveAssessmentForStudent(req.auth!.student);
        res.status(200).json({ active });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/start',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const state = await startOrResumeAssessment(req.auth!.student);
        res.status(200).json(state);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/:assessmentId',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const state = await getAssessmentByIdForStudent(
          req.auth!.student,
          String(req.params.assessmentId)
        );
        res.status(200).json(state);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:assessmentId/theory/answer',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const parsed = answerPayloadSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(
            400,
            parsed.error.issues[0]?.message ?? 'Invalid answer payload.',
            'VALIDATION_ERROR'
          );
        }

        const state = await submitTheoryAnswer(
          req.auth!.student,
          String(req.params.assessmentId),
          parsed.data
        );
        res.status(200).json(state);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:assessmentId/practical/start',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const state = await startPracticalStage(
          req.auth!.student,
          String(req.params.assessmentId)
        );
        res.status(200).json(state);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:assessmentId/practical/upload-zip',
    (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      zipUpload.single('file')(req, res, (uploadErr) => {
        if (uploadErr instanceof multer.MulterError) {
          if (uploadErr.code === 'LIMIT_FILE_SIZE') {
            next(
              new HttpError(
                400,
                'ZIP archive exceeds the 10 MB maximum upload size.',
                'FILE_TOO_LARGE'
              )
            );
            return;
          }
          next(new HttpError(400, uploadErr.message, 'UPLOAD_ERROR'));
          return;
        }
        if (uploadErr) {
          next(uploadErr);
          return;
        }
        next();
      });
    },
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        if (!req.file) {
          throw new HttpError(400, 'Please attach a .zip archive file.', 'FILE_REQUIRED');
        }
        const state = await uploadPracticalZip(
          req.auth!.student,
          String(req.params.assessmentId),
          {
            originalname: req.file.originalname,
            buffer: req.file.buffer,
            size: req.file.size,
          }
        );
        res.status(200).json(state);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:assessmentId/practical/git-repo',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const schema = z.object({ repoUrl: z.string().min(1, 'Repository URL is required.') });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(
            400,
            parsed.error.issues[0]?.message ?? 'Invalid repository URL.',
            'VALIDATION_ERROR'
          );
        }

        const state = await submitPracticalGitRepo(
          req.auth!.student,
          String(req.params.assessmentId),
          parsed.data.repoUrl
        );
        res.status(200).json(state);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:assessmentId/practical/answer',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const parsed = answerPayloadSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(
            400,
            parsed.error.issues[0]?.message ?? 'Invalid answer payload.',
            'VALIDATION_ERROR'
          );
        }

        const state = await submitPracticalAnswer(
          req.auth!.student,
          String(req.params.assessmentId),
          parsed.data
        );
        res.status(200).json(state);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:assessmentId/practical/skip',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const state = await skipPracticalStage(
          req.auth!.student,
          String(req.params.assessmentId)
        );
        res.status(200).json(state);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:assessmentId/resume',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const state = await resumePausedAssessment(
          req.auth!.student,
          String(req.params.assessmentId)
        );
        res.status(200).json(state);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:assessmentId/finalize',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const result = await finalizeAssessment(
          req.auth!.student,
          String(req.params.assessmentId)
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:assessmentId/end-early',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const result = await endAssessmentEarlyAndEvaluate(
          req.auth!.student,
          String(req.params.assessmentId)
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:assessmentId/live-token',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const tokenData = await createLiveTokenForAssessment(
          req.auth!.student,
          String(req.params.assessmentId)
        );
        res.status(200).json(tokenData);
      } catch (err) {
        next(err);
      }
    }
  );

  const liveTurnSchema = z.object({
    questionText: z.string().max(12000).optional(),
    transcriptText: z.string().max(12000).optional(),
    nextPendingQuestionText: z.string().max(12000).optional(),
    inputMode: z.enum(['voice', 'text_fallback_after_stt_failure']).optional(),
    completeStage: z.enum(['theory', 'practical']).optional(),
    topicAssessments: z
      .array(
        z.object({
          topicCode: z.string().min(1),
          coverageMode: z.enum(['unassessed', 'direct', 'indirect']),
          notes: z.string(),
        })
      )
      .optional(),
  });

  router.post(
    '/:assessmentId/live-turn',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const parsed = liveTurnSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(
            400,
            parsed.error.issues[0]?.message ?? 'Invalid live turn payload.',
            'VALIDATION_ERROR'
          );
        }
        const state = await saveLiveInterviewTurn(
          req.auth!.student,
          String(req.params.assessmentId),
          parsed.data
        );
        res.status(200).json(state);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
