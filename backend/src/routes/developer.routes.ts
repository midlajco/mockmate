import { Router, type NextFunction, type Response } from 'express';
import { z } from 'zod';
import {
  type AuthenticatedRequest,
  createLoginRateLimiter,
  requireAuthenticatedStudent,
  requireDatabaseConnected,
  requireDeveloperAccess,
} from '../middleware/auth.middleware.js';
import {
  HttpError,
  lockDeveloperSession,
  unlockDeveloperSession,
} from '../services/auth.service.js';
import {
  createDeveloperSprint,
  deleteDeveloperTopic,
  importFullSprintJson,
  listDeveloperSprintsAndTopics,
  switchStudentSprint,
  upsertTopicsForSprint,
} from '../services/developer.service.js';

const unlockSchema = z.object({
  accessKey: z.string().trim().min(1, 'Developer access key is required.').max(256),
});

const switchSprintSchema = z.object({
  sprintId: z.string().trim().min(1, 'Sprint ID is required.'),
  resetProgress: z.boolean().default(true),
});

const revisionResourceSchema = z.object({
  title: z.string().trim().min(1, 'Revision resource title is required.'),
  summary: z.string().trim().min(1, 'Revision resource summary is required.'),
  focusPoints: z.array(z.string().trim().min(1)).default([]),
});

const topicItemSchema = z.object({
  order: z.number().int().min(1).optional(),
  code: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(2, 'Topic title is required.').max(200),
  learningObjectives: z.array(z.string().trim().min(1)).default([]),
  keyConcepts: z.array(z.string().trim().min(1)).default([]),
  practicalExpectations: z.array(z.string().trim().min(1)).default([]),
  revisionResources: z.array(revisionResourceSchema).default([]),
});

const createSprintSchema = z.object({
  code: z.string().trim().min(2, 'Sprint code is required.').max(100),
  order: z.number().int().min(1).optional(),
  title: z.string().trim().min(2, 'Sprint title is required.').max(200),
  description: z.string().trim().min(5, 'Sprint description is required.').max(2000),
  targetDurationMinutes: z.number().int().min(15).max(300).default(70),
  supportedLanguages: z.array(z.string().trim().min(1)).min(1).default(['javascript', 'typescript']),
  isActive: z.boolean().default(true),
});

const uploadTopicsSchema = z.object({
  sprintId: z.string().trim().min(1, 'Target sprint ID is required.'),
  mode: z.enum(['upsert', 'replace']).default('upsert'),
  topics: z.array(topicItemSchema).min(1, 'Provide at least one topic to upload.').max(100),
});

const importSprintJsonSchema = z.object({
  sprint: z.object({
    code: z.string().trim().min(2).max(100),
    order: z.number().int().min(1).optional(),
    title: z.string().trim().min(2).max(200),
    description: z.string().trim().min(5).max(2000),
    targetDurationMinutes: z.number().int().min(15).max(300).optional(),
    supportedLanguages: z.array(z.string().trim().min(1)).optional(),
    isActive: z.boolean().optional(),
    version: z.number().int().min(1).optional(),
    topics: z.array(topicItemSchema).min(1, 'Sprint JSON must include at least one topic.').max(100),
  }),
  mode: z.enum(['upsert', 'replace']).default('upsert'),
  selectAfterImport: z.boolean().default(true),
  resetProgress: z.boolean().default(true),
});

function parseOrThrow<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(
      400,
      parsed.error.issues[0]?.message ?? 'Invalid request payload.',
      'VALIDATION_ERROR'
    );
  }
  return parsed.data;
}

export function createDeveloperRouter(): Router {
  const router = Router();
  const unlockLimiter = createLoginRateLimiter();

  router.use(requireDatabaseConnected, requireAuthenticatedStudent);

  router.post(
    '/unlock',
    unlockLimiter,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const { accessKey } = parseOrThrow(unlockSchema, req.body);
        await unlockDeveloperSession(req.auth!.sessionId, req.auth!.user, accessKey);
        res.status(200).json({ isDeveloper: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/lock',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        await lockDeveloperSession(req.auth!.sessionId);
        res.status(200).json({
          isDeveloper:
            req.auth!.user.role === 'developer'
              ? true
              : false,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.use(requireDeveloperAccess);

  router.get(
    '/sprints',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const data = await listDeveloperSprintsAndTopics(req.auth!.student);
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/sprint',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const { sprintId, resetProgress } = parseOrThrow(switchSprintSchema, req.body);
        const result = await switchStudentSprint(req.auth!.student, sprintId, resetProgress);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/sprints',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const input = parseOrThrow(createSprintSchema, req.body);
        const sprint = await createDeveloperSprint(input);
        res.status(201).json({ sprint });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/sprints/import-json',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const { sprint, mode, selectAfterImport, resetProgress } = parseOrThrow(
          importSprintJsonSchema,
          req.body
        );
        const result = await importFullSprintJson(sprint, req.auth!.student, {
          mode,
          selectAfterImport,
          resetProgress,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/topics/upload',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const { sprintId, mode, topics } = parseOrThrow(uploadTopicsSchema, req.body);
        const result = await upsertTopicsForSprint(sprintId, mode, topics);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/topics/:topicId',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const rawTopicId = Array.isArray(req.params.topicId)
          ? req.params.topicId[0]
          : req.params.topicId;
        const result = await deleteDeveloperTopic(rawTopicId ?? '');
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
