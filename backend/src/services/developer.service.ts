import mongoose, { type Types } from 'mongoose';
import {
  Assessment,
  Sprint,
  Topic,
  type IRevisionResource,
  type IStudent,
} from '../models/index.js';
import { HttpError } from './auth.service.js';

export interface TopicUploadInput {
  order?: number;
  code?: string;
  title: string;
  learningObjectives?: string[];
  keyConcepts?: string[];
  practicalExpectations?: string[];
  revisionResources?: IRevisionResource[];
}

export interface CreateSprintInput {
  code: string;
  order?: number;
  title: string;
  description: string;
  targetDurationMinutes?: number;
  supportedLanguages?: string[];
  isActive?: boolean;
}

export interface ImportSprintJsonInput {
  code: string;
  order?: number;
  title: string;
  description: string;
  targetDurationMinutes?: number;
  supportedLanguages?: string[];
  isActive?: boolean;
  version?: number;
  topics: TopicUploadInput[];
}

export function slugifyCode(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `item-${Date.now()}`;
}

function cleanStringList(items: string[] | undefined): string[] {
  return (items ?? []).map((item) => item.trim()).filter(Boolean);
}

function buildDefaultRevisionResource(
  title: string,
  keyConcepts: string[],
  learningObjectives: string[]
): IRevisionResource[] {
  const focusPoints = keyConcepts.length > 0 ? keyConcepts.slice(0, 4) : learningObjectives.slice(0, 4);
  if (focusPoints.length === 0) {
    return [];
  }
  return [
    {
      title: `${title} Study Guide`,
      summary: `Review core principles and practical trade-offs for ${title}.`,
      focusPoints,
    },
  ];
}

function isMongoDuplicateError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: number }).code === 11000
  );
}

export async function listDeveloperSprintsAndTopics(student: IStudent) {
  const [sprints, topics, activeAssessment] = await Promise.all([
    Sprint.find().sort({ order: 1 }).lean(),
    Topic.find().sort({ order: 1 }).lean(),
    Assessment.findOne({
      studentId: student._id,
      sprintId: student.currentSprintId,
      status: { $in: ['in_progress', 'failed_outage_paused'] },
    })
      .select('_id stage status cycleNumber attemptNumber')
      .lean(),
  ]);

  const topicsBySprintId = new Map<string, typeof topics>();
  for (const topic of topics) {
    const key = String(topic.sprintId);
    const bucket = topicsBySprintId.get(key) ?? [];
    bucket.push(topic);
    topicsBySprintId.set(key, bucket);
  }

  return {
    currentSprintId: String(student.currentSprintId),
    studentStatus: {
      sprintCompletionStatus: student.sprintCompletionStatus,
      currentCycleNumber: student.currentCycleNumber,
      attemptsUsedInCycle: student.attemptsUsedInCycle,
      mentorReviewStatus: student.mentorReviewStatus,
      activeAssessmentId: activeAssessment ? String(activeAssessment._id) : null,
      activeAssessmentStage: activeAssessment?.stage ?? null,
    },
    sprints: sprints.map((sprint) => {
      const sprintTopics = topicsBySprintId.get(String(sprint._id)) ?? [];
      return {
        id: String(sprint._id),
        code: sprint.code,
        order: sprint.order,
        title: sprint.title,
        description: sprint.description,
        targetDurationMinutes: sprint.targetDurationMinutes,
        supportedLanguages: sprint.supportedLanguages,
        isActive: sprint.isActive,
        version: sprint.version,
        topicsCount: sprintTopics.length,
        topics: sprintTopics.map((topic) => ({
          id: String(topic._id),
          order: topic.order,
          code: topic.code,
          title: topic.title,
          learningObjectives: topic.learningObjectives,
          keyConcepts: topic.keyConcepts,
          practicalExpectations: topic.practicalExpectations,
          revisionResources: topic.revisionResources,
        })),
      };
    }),
  };
}

export async function switchStudentSprint(
  student: IStudent,
  sprintId: string,
  resetProgress = true
) {
  if (!mongoose.isValidObjectId(sprintId)) {
    throw new HttpError(400, 'Invalid sprint identifier.', 'INVALID_SPRINT_ID');
  }

  const [sprint, topicCount] = await Promise.all([
    Sprint.findById(sprintId),
    Topic.countDocuments({ sprintId }),
  ]);

  if (!sprint) {
    throw new HttpError(404, 'Selected sprint was not found.', 'SPRINT_NOT_FOUND');
  }

  student.currentSprintId = sprint._id as Types.ObjectId;
  if (resetProgress) {
    student.sprintCompletionStatus = 'in_progress';
    student.attemptsUsedInCycle = 0;
    student.attemptUnlockAt = null;
    student.mentorReviewStatus = 'not_started';
    student.mentorReviewUpdatedAt = null;
  }

  await Promise.all([
    student.save(),
    resetProgress
      ? Assessment.updateMany(
          {
            studentId: student._id,
            sprintId: { $ne: sprint._id },
            status: { $in: ['in_progress', 'failed_outage_paused'] },
          },
          {
            $set: {
              stage: 'aborted_technical',
              status: 'completed',
              completedAt: new Date(),
              lastSavedAt: new Date(),
            },
          }
        )
      : Promise.resolve(),
  ]);

  return {
    currentSprintId: String(sprint._id),
    sprintTitle: sprint.title,
    sprintOrder: sprint.order,
    topicCount,
    resetProgress,
  };
}

export async function createDeveloperSprint(input: CreateSprintInput) {
  const normalizedCode = slugifyCode(input.code);
  const existingMax = await Sprint.findOne().sort({ order: -1 }).select('order').lean();
  const nextOrder = input.order ?? (existingMax ? existingMax.order + 1 : 1);

  try {
    const sprint = await Sprint.create({
      code: normalizedCode,
      order: nextOrder,
      title: input.title.trim(),
      description: input.description.trim(),
      targetDurationMinutes: input.targetDurationMinutes ?? 70,
      supportedLanguages: cleanStringList(input.supportedLanguages).length
        ? cleanStringList(input.supportedLanguages)
        : ['javascript', 'typescript'],
      isActive: input.isActive ?? true,
      version: 1,
    });

    return {
      id: String(sprint._id),
      code: sprint.code,
      order: sprint.order,
      title: sprint.title,
      description: sprint.description,
      targetDurationMinutes: sprint.targetDurationMinutes,
      supportedLanguages: sprint.supportedLanguages,
      isActive: sprint.isActive,
      version: sprint.version,
    };
  } catch (err) {
    if (isMongoDuplicateError(err)) {
      throw new HttpError(
        409,
        `A sprint with code "${normalizedCode}" or order ${nextOrder} already exists.`,
        'SPRINT_CONFLICT'
      );
    }
    throw err;
  }
}

export async function upsertTopicsForSprint(
  sprintId: string,
  mode: 'upsert' | 'replace',
  rawTopics: TopicUploadInput[]
) {
  if (!mongoose.isValidObjectId(sprintId)) {
    throw new HttpError(400, 'Invalid sprint identifier.', 'INVALID_SPRINT_ID');
  }

  const sprint = await Sprint.findById(sprintId).lean();
  if (!sprint) {
    throw new HttpError(404, 'Target sprint was not found.', 'SPRINT_NOT_FOUND');
  }

  const existingTopics = await Topic.find({ sprintId: sprint._id }).sort({ order: 1 }).lean();
  let nextAutoOrder =
    mode === 'replace'
      ? 1
      : (existingTopics[existingTopics.length - 1]?.order ?? 0) + 1;

  const normalized = rawTopics.map((item) => {
    const title = item.title.trim();
    const code = item.code?.trim() ? slugifyCode(item.code) : slugifyCode(title);
    const order = item.order ?? nextAutoOrder++;
    const learningObjectives = cleanStringList(item.learningObjectives);
    const keyConcepts = cleanStringList(item.keyConcepts);
    const practicalExpectations = cleanStringList(item.practicalExpectations);
    const revisionResources =
      item.revisionResources && item.revisionResources.length > 0
        ? item.revisionResources.map((res) => ({
            title: res.title.trim(),
            summary: res.summary.trim(),
            focusPoints: cleanStringList(res.focusPoints),
          }))
        : buildDefaultRevisionResource(title, keyConcepts, learningObjectives);

    return {
      order,
      code,
      title,
      learningObjectives,
      keyConcepts,
      practicalExpectations,
      revisionResources,
    };
  });

  const seenCodes = new Set<string>();
  const seenOrders = new Set<number>();
  for (const t of normalized) {
    if (seenCodes.has(t.code)) {
      throw new HttpError(400, `Duplicate topic code "${t.code}" in upload payload.`, 'DUPLICATE_TOPIC_CODE');
    }
    if (seenOrders.has(t.order)) {
      throw new HttpError(400, `Duplicate topic order "${t.order}" in upload payload.`, 'DUPLICATE_TOPIC_ORDER');
    }
    seenCodes.add(t.code);
    seenOrders.add(t.order);
  }

  if (mode === 'replace') {
    await Topic.deleteMany({ sprintId: sprint._id });
    const inserted = await Topic.insertMany(
      normalized.map((topic) => ({
        sprintId: sprint._id,
        ...topic,
      }))
    );

    return {
      sprintId: String(sprint._id),
      sprintTitle: sprint.title,
      mode,
      uploadedCount: inserted.length,
      totalSprintTopics: inserted.length,
    };
  }

  // Upsert mode: temporarily move any conflicting non-target order values out of the way
  // so swapping orders or reusing an order across topics never triggers E11000.
  const conflictingOrders = existingTopics.filter(
    (existing) => seenOrders.has(existing.order) && !seenCodes.has(existing.code)
  );
  if (conflictingOrders.length > 0) {
    const maxExistingOrder = Math.max(...existingTopics.map((t) => t.order), ...seenOrders, 0);
    await Promise.all(
      conflictingOrders.map((doc, idx) =>
        Topic.updateOne(
          { _id: doc._id },
          { $set: { order: maxExistingOrder + 1000 + idx } }
        )
      )
    );
  }

  // Also temporarily move target docs whose order is changing to avoid intra-batch order collisions
  const existingByCode = new Map(existingTopics.map((t) => [t.code, t]));
  const changingTargetDocs = normalized.filter((t) => {
    const existing = existingByCode.get(t.code);
    return existing && existing.order !== t.order;
  });
  if (changingTargetDocs.length > 0) {
    const tempBase = Math.max(...existingTopics.map((t) => t.order), ...seenOrders, 0) + 5000;
    await Promise.all(
      changingTargetDocs.map((t, idx) =>
        Topic.updateOne(
          { sprintId: sprint._id, code: t.code },
          { $set: { order: tempBase + idx } }
        )
      )
    );
  }

  for (const topic of normalized) {
    await Topic.findOneAndUpdate(
      { sprintId: sprint._id, code: topic.code },
      { $set: topic },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );
  }

  const totalSprintTopics = await Topic.countDocuments({ sprintId: sprint._id });

  return {
    sprintId: String(sprint._id),
    sprintTitle: sprint.title,
    mode,
    uploadedCount: normalized.length,
    totalSprintTopics,
  };
}

export async function importFullSprintJson(
  input: ImportSprintJsonInput,
  student: IStudent,
  options: { mode?: 'upsert' | 'replace'; selectAfterImport?: boolean; resetProgress?: boolean }
) {
  const normalizedCode = slugifyCode(input.code);
  const existingSprint = await Sprint.findOne({ code: normalizedCode });

  let sprintId: string;
  if (existingSprint) {
    if (input.order !== undefined) existingSprint.order = input.order;
    existingSprint.title = input.title.trim();
    existingSprint.description = input.description.trim();
    if (input.targetDurationMinutes !== undefined) {
      existingSprint.targetDurationMinutes = input.targetDurationMinutes;
    }
    if (input.supportedLanguages && input.supportedLanguages.length > 0) {
      existingSprint.supportedLanguages = cleanStringList(input.supportedLanguages);
    }
    if (input.isActive !== undefined) existingSprint.isActive = input.isActive;
    if (input.version !== undefined) existingSprint.version = input.version;

    try {
      await existingSprint.save();
    } catch (err) {
      if (isMongoDuplicateError(err)) {
        throw new HttpError(
          409,
          `Another sprint already uses order ${existingSprint.order}.`,
          'SPRINT_CONFLICT'
        );
      }
      throw err;
    }
    sprintId = String(existingSprint._id);
  } else {
    const created = await createDeveloperSprint({
      code: normalizedCode,
      order: input.order,
      title: input.title,
      description: input.description,
      targetDurationMinutes: input.targetDurationMinutes,
      supportedLanguages: input.supportedLanguages,
      isActive: input.isActive,
    });
    sprintId = created.id;
  }

  const topicResult = await upsertTopicsForSprint(
    sprintId,
    options.mode ?? 'upsert',
    input.topics
  );

  if (options.selectAfterImport) {
    await switchStudentSprint(student, sprintId, options.resetProgress ?? true);
  }

  return {
    ...topicResult,
    sprintCode: normalizedCode,
    selected: Boolean(options.selectAfterImport),
  };
}

export async function deleteDeveloperTopic(topicId: string) {
  if (!mongoose.isValidObjectId(topicId)) {
    throw new HttpError(400, 'Invalid topic identifier.', 'INVALID_TOPIC_ID');
  }

  const deleted = await Topic.findByIdAndDelete(topicId).lean();
  if (!deleted) {
    throw new HttpError(404, 'Topic not found.', 'TOPIC_NOT_FOUND');
  }

  return {
    deletedTopicId: String(deleted._id),
    sprintId: String(deleted.sprintId),
    title: deleted.title,
  };
}
