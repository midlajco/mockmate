import mongoose, { type Types } from 'mongoose';
import { getEnv, getExternalReadiness } from '../config/env.js';
import {
  Answer,
  Assessment,
  PracticalTask,
  Report,
  Sprint,
  Submission,
  Topic,
  type AnswerInputMode,
  type IAnswer,
  type IAssessment,
  type ISprint,
  type IStudent,
  type ITopic,
  type ITopicProgressSnapshot,
} from '../models/index.js';
import { HttpError } from './auth.service.js';
import {
  analyzeSubmittedCodeStatically,
  createEphemeralLiveSessionToken,
  evaluatePracticalAnswerAndDecideNext,
  evaluateTheoryAnswerAndDecideNext,
  GeminiOutageError,
  generateFinalEvaluationReport,
  generateInitialTheoryQuestion,
  generatePracticalTask,
} from './gemini.service.js';
import { generateReportPdfBuffer } from './pdf-report.service.js';
import {
  deletePrivateObject,
  getPrivateObject,
  putPrivateObject,
} from './storage.service.js';
import { reconcileManualMentorUpdate } from './student.service.js';
import {
  inspectZipBufferSafely,
  ZipValidationError,
  type ZipInspectionResult,
} from './zip-inspector.service.js';

const MAX_ATTEMPTS_PER_CYCLE = 5;
const inFlightPracticalTasks = new Map<string, Promise<void>>();

function mapTopicCodesToIds(codes: string[], topics: ITopic[]): Types.ObjectId[] {
  const byCode = new Map(topics.map((t) => [t.code.toLowerCase(), t._id as Types.ObjectId]));
  const matched = codes
    .map((c) => byCode.get(c.toLowerCase()))
    .filter((id): id is Types.ObjectId => Boolean(id));
  if (matched.length > 0) return matched;
  return topics[0] ? [topics[0]._id as Types.ObjectId] : [];
}

function applyTopicUpdates(
  current: ITopicProgressSnapshot[],
  updates: {
    topicCode: string;
    coverageMode: 'unassessed' | 'direct' | 'indirect';
    interimNotes: string;
  }[],
  askedTopicIds: Types.ObjectId[]
): ITopicProgressSnapshot[] {
  const askedSet = new Set(askedTopicIds.map((id) => String(id)));
  const updateMap = new Map(updates.map((u) => [u.topicCode.toLowerCase(), u]));

  return current.map((entry) => {
    const wasAskedDirectly = askedSet.has(String(entry.topicId));
    const u = updateMap.get(entry.topicCode.toLowerCase());

    let nextMode = entry.coverageMode;
    if (u) {
      if (entry.coverageMode === 'direct') {
        nextMode = 'direct';
      } else if (entry.coverageMode === 'indirect' && u.coverageMode === 'unassessed') {
        nextMode = 'indirect';
      } else {
        nextMode = u.coverageMode;
      }
    }

    return {
      topicId: entry.topicId,
      topicCode: entry.topicCode,
      topicTitle: entry.topicTitle,
      coverageMode: nextMode,
      interimNotes: u?.interimNotes ? u.interimNotes : entry.interimNotes,
      questionsAsked: wasAskedDirectly ? entry.questionsAsked + 1 : entry.questionsAsked,
    };
  });
}

export async function hydrateAssessmentState(
  assessment: IAssessment,
  preloaded?: {
    sprint?: ISprint;
    topics?: ITopic[];
    answers?: IAnswer[];
  }
) {
  const env = getEnv();
  const [sprint, topics, answers, practicalTasks, submissions] = await Promise.all([
    preloaded?.sprint ? Promise.resolve(preloaded.sprint) : Sprint.findById(assessment.sprintId).lean(),
    preloaded?.topics
      ? Promise.resolve(preloaded.topics)
      : Topic.find({ sprintId: assessment.sprintId }).sort({ order: 1 }).lean(),
    preloaded?.answers
      ? Promise.resolve(preloaded.answers)
      : Answer.find({ assessmentId: assessment._id }).sort({ sequenceNumber: 1 }).lean(),
    PracticalTask.find({ assessmentId: assessment._id }).sort({ createdAt: 1 }).lean(),
    Submission.find({ assessmentId: assessment._id }).sort({ createdAt: -1 }).lean(),
  ]);

  if (!sprint) {
    throw new HttpError(404, 'Sprint for this assessment was not found.', 'SPRINT_NOT_FOUND');
  }

  return {
    voiceProvider: env.VOICE_PROVIDER,
    storageProvider: env.STORAGE_PROVIDER,
    assessment: {
      id: String(assessment._id),
      sprintId: String(assessment.sprintId),
      cycleNumber: assessment.cycleNumber,
      attemptNumber: assessment.attemptNumber,
      stage: assessment.stage,
      status: assessment.status,
      startedAt: assessment.startedAt.toISOString(),
      lastSavedAt: assessment.lastSavedAt.toISOString(),
      completedAt: assessment.completedAt ? assessment.completedAt.toISOString() : null,
      currentDifficulty: assessment.currentDifficulty,
      topicProgress: assessment.topicProgress.map((tp) => ({
        topicId: String(tp.topicId),
        topicCode: tp.topicCode,
        topicTitle: tp.topicTitle,
        coverageMode: tp.coverageMode,
        interimNotes: tp.interimNotes,
        questionsAsked: tp.questionsAsked,
      })),
      currentPendingQuestion: assessment.currentPendingQuestion
        ? {
            stage: assessment.currentPendingQuestion.stage,
            questionText: assessment.currentPendingQuestion.questionText,
            topicIds: assessment.currentPendingQuestion.topicIds.map(String),
            isFollowUp: assessment.currentPendingQuestion.isFollowUp,
            parentAnswerId: assessment.currentPendingQuestion.parentAnswerId
              ? String(assessment.currentPendingQuestion.parentAnswerId)
              : null,
            generatedAt: assessment.currentPendingQuestion.generatedAt.toISOString(),
          }
        : null,
      geminiOutagePauseInfo: assessment.geminiOutagePauseInfo
        ? {
            pausedAt: assessment.geminiOutagePauseInfo.pausedAt.toISOString(),
            step: assessment.geminiOutagePauseInfo.step,
            message: assessment.geminiOutagePauseInfo.message,
          }
        : null,
    },
    sprint: {
      id: String(sprint._id),
      code: sprint.code,
      title: sprint.title,
      targetDurationMinutes: sprint.targetDurationMinutes,
      supportedLanguages: sprint.supportedLanguages,
      topics: topics.map((t) => ({
        id: String(t._id),
        order: t.order,
        code: t.code,
        title: t.title,
      })),
    },
    answers: answers.map((a) => ({
      id: String(a._id),
      stage: a.stage,
      sequenceNumber: a.sequenceNumber,
      topicIds: a.topicIds.map(String),
      isFollowUp: a.isFollowUp,
      questionText: a.questionText,
      inputMode: a.inputMode,
      voiceRetryCount: a.voiceRetryCount,
      transcriptText: a.transcriptText,
      aiMicroEvaluation: a.aiMicroEvaluation ?? null,
      savedAt: a.savedAt.toISOString(),
    })),
    practicalTasks: practicalTasks.map((pt) => ({
      id: String(pt._id),
      taskType: pt.taskType,
      title: pt.title,
      prompt: pt.prompt,
      requirements: pt.requirements,
      requiresZipUpload: pt.requiresZipUpload,
      staticEvaluationCriteria: pt.staticEvaluationCriteria,
      status: pt.status,
    })),
    submissions: submissions.map((s) => ({
      id: String(s._id),
      originalFilename: s.originalFilename,
      sizeBytes: s.sizeBytes,
      zipLifecycleStatus: s.zipLifecycleStatus,
      projectTreeSummary: s.projectTreeSummary,
      analyzedFiles: s.analyzedFiles,
      skippedFiles: s.skippedFiles,
      staticAnalysisFindings: s.staticAnalysisFindings ?? null,
    })),
  };
}

export async function getActiveAssessmentForStudent(student: IStudent) {
  const existing = await Assessment.findOne({
    studentId: student._id,
    sprintId: student.currentSprintId,
    status: { $in: ['in_progress', 'failed_outage_paused'] },
  }).sort({ createdAt: -1 });

  if (!existing) {
    return null;
  }
  return hydrateAssessmentState(existing);
}

export async function getAssessmentByIdForStudent(
  student: IStudent,
  assessmentId: string
) {
  if (!mongoose.isValidObjectId(assessmentId)) {
    throw new HttpError(400, 'Invalid assessment identifier.', 'INVALID_ASSESSMENT_ID');
  }

  const assessment = await Assessment.findOne({
    _id: assessmentId,
    studentId: student._id,
  });

  if (!assessment) {
    throw new HttpError(404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }

  return hydrateAssessmentState(assessment);
}

export async function startOrResumeAssessment(studentInput: IStudent) {
  const student = await reconcileManualMentorUpdate(studentInput);

  const existing = await Assessment.findOne({
    studentId: student._id,
    sprintId: student.currentSprintId,
    status: { $in: ['in_progress', 'failed_outage_paused'] },
  }).sort({ createdAt: -1 });

  if (existing) {
    return hydrateAssessmentState(existing);
  }

  const now = new Date();
  if (student.sprintCompletionStatus === 'passed_mockmate_pending_mentor') {
    throw new HttpError(
      400,
      'You have already passed MockMate for this sprint and are awaiting mentor review.',
      'AWAITING_MENTOR_REVIEW'
    );
  }
  if (student.sprintCompletionStatus === 'completed') {
    throw new HttpError(400, 'This sprint is already completed.', 'SPRINT_COMPLETED');
  }
  if (student.attemptUnlockAt && student.attemptUnlockAt > now) {
    throw new HttpError(
      403,
      `Your second attempt is locked until ${student.attemptUnlockAt.toISOString()}.`,
      'ATTEMPT_COOLDOWN_ACTIVE'
    );
  }
  const maxAttempts = student.maxAttemptsPerCycle ?? MAX_ATTEMPTS_PER_CYCLE;
  if (student.attemptsUsedInCycle >= maxAttempts) {
    throw new HttpError(
      403,
      'No attempts remaining in the current cycle. Start a new cycle from your dashboard.',
      'NO_ATTEMPTS_REMAINING'
    );
  }

  const readiness = getExternalReadiness();
  if (!readiness.allAssessmentServicesReady) {
    throw new HttpError(
      503,
      'Assessment services are not fully configured. No attempt was consumed.',
      'SERVICES_NOT_READY'
    );
  }

  const [sprint, topics] = await Promise.all([
    Sprint.findById(student.currentSprintId),
    Topic.find({ sprintId: student.currentSprintId }).sort({ order: 1 }),
  ]);
  if (!sprint) {
    throw new HttpError(404, 'Assigned sprint not found.', 'SPRINT_NOT_FOUND');
  }
  if (topics.length === 0) {
    throw new HttpError(
      400,
      'Current sprint has no imported topics yet. Upload topics before starting an assessment.',
      'TOPICS_MISSING'
    );
  }

  let initialQ;
  try {
    initialQ = await generateInitialTheoryQuestion({
      sprint,
      topics,
      studentName: student.name,
    });
  } catch (err) {
    if (err instanceof GeminiOutageError) {
      throw new HttpError(
        503,
        `${err.message} No attempt was consumed. Please try again shortly.`,
        'GEMINI_UNAVAILABLE_BEFORE_START'
      );
    }
    throw err;
  }

  const nextAttemptNumber = student.attemptsUsedInCycle + 1;
  const targetTopicIds = mapTopicCodesToIds(initialQ.targetTopicCodes, topics);

  const created = await Assessment.create({
    studentId: student._id,
    sprintId: sprint._id,
    cycleNumber: student.currentCycleNumber,
    attemptNumber: nextAttemptNumber,
    stage: 'theory',
    status: 'in_progress',
    startedAt: now,
    lastSavedAt: now,
    completedAt: null,
    currentDifficulty: initialQ.difficulty,
    topicProgress: topics.map((t) => ({
      topicId: t._id as Types.ObjectId,
      topicCode: t.code,
      topicTitle: t.title,
      coverageMode: 'unassessed',
      interimNotes: '',
      questionsAsked: 0,
    })),
    currentPendingQuestion: {
      stage: 'theory',
      questionText: initialQ.questionText,
      topicIds: targetTopicIds,
      isFollowUp: false,
      parentAnswerId: null,
      generatedAt: now,
    },
    evaluationState: {},
    geminiOutagePauseInfo: null,
  });

  try {
    student.attemptsUsedInCycle = nextAttemptNumber;
    student.attemptUnlockAt = null;
    await student.save();
  } catch (saveErr) {
    await Assessment.deleteOne({ _id: created._id }).catch(() => undefined);
    throw saveErr;
  }

  return hydrateAssessmentState(created, { sprint, topics, answers: [] });
}

async function pauseAssessmentOnGeminiOutage(
  assessment: IAssessment,
  step: string,
  err: GeminiOutageError
): Promise<never> {
  assessment.status = 'failed_outage_paused';
  assessment.geminiOutagePauseInfo = {
    pausedAt: new Date(),
    step,
    message: err.message,
  };
  assessment.lastSavedAt = new Date();
  await assessment.save();

  throw new HttpError(
    503,
    'Your progress has been saved, but the AI service is temporarily unavailable. Click Resume Assessment to continue without losing progress.',
    'GEMINI_OUTAGE_PAUSED',
    { assessmentId: String(assessment._id) }
  );
}

async function runTheoryEvaluationStep(params: {
  assessment: IAssessment;
  sprint: ISprint;
  topics: ITopic[];
  latestAnswer: IAnswer;
  priorAnswers: IAnswer[];
  targetTopicIds: Types.ObjectId[];
}) {
  const { assessment, sprint, topics, latestAnswer, priorAnswers, targetTopicIds } = params;
  const idToCode = new Map(topics.map((t) => [String(t._id), t.code]));
  const targetTopicCodes = targetTopicIds
    .map((id) => idToCode.get(String(id)))
    .filter((c): c is string => Boolean(c));

  try {
    const decision = await evaluateTheoryAnswerAndDecideNext({
      sprint,
      topics,
      topicProgress: assessment.topicProgress,
      currentDifficulty: assessment.currentDifficulty,
      previousAnswers: priorAnswers,
      latestAnswer: {
        sequenceNumber: latestAnswer.sequenceNumber,
        questionText: latestAnswer.questionText,
        transcriptText: latestAnswer.transcriptText,
        targetTopicCodes,
        isFollowUp: latestAnswer.isFollowUp,
      },
    });

    latestAnswer.aiMicroEvaluation = decision.microEvaluation;

    assessment.topicProgress = applyTopicUpdates(
      assessment.topicProgress,
      decision.topicUpdates,
      targetTopicIds
    );
    assessment.currentDifficulty = decision.nextDifficulty;
    assessment.geminiOutagePauseInfo = null;
    assessment.status = 'in_progress';
    assessment.lastSavedAt = new Date();

    if (decision.shouldConcludeTheory) {
      assessment.stage = 'practical';
      assessment.currentPendingQuestion = null;
    } else if (decision.nextQuestion) {
      const nextTopicIds = mapTopicCodesToIds(decision.nextQuestion.targetTopicCodes, topics);
      assessment.currentPendingQuestion = {
        stage: 'theory',
        questionText: decision.nextQuestion.questionText,
        topicIds: nextTopicIds,
        isFollowUp: decision.nextQuestion.isFollowUp,
        parentAnswerId: decision.nextQuestion.isFollowUp
          ? (latestAnswer._id as Types.ObjectId)
          : null,
        generatedAt: new Date(),
      };
    }

    await Promise.all([latestAnswer.save(), assessment.save()]);
    if (decision.shouldConcludeTheory) {
      // Pre-warm Stage 2 practical task immediately in background so it is ready when UI transitions
      void ensurePracticalTaskCreated(String(assessment._id)).catch(() => undefined);
    }
    return hydrateAssessmentState(assessment, {
      sprint,
      topics,
      answers: [...priorAnswers, latestAnswer],
    });
  } catch (err) {
    if (err instanceof GeminiOutageError) {
      await pauseAssessmentOnGeminiOutage(assessment, 'theory_evaluation', err);
    }
    throw err;
  }
}

export async function submitTheoryAnswer(
  student: IStudent,
  assessmentId: string,
  payload: {
    transcriptText: string;
    inputMode: AnswerInputMode;
    voiceRetryCount: 0 | 1;
    sttFailureReason?: string;
  }
) {
  if (!mongoose.isValidObjectId(assessmentId)) {
    throw new HttpError(400, 'Invalid assessment identifier.', 'INVALID_ASSESSMENT_ID');
  }

  const assessment = await Assessment.findOne({
    _id: assessmentId,
    studentId: student._id,
  });

  if (!assessment) {
    throw new HttpError(404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }
  if (assessment.status === 'failed_outage_paused') {
    throw new HttpError(
      409,
      'Assessment is paused due to a temporary AI outage. Resume assessment first.',
      'ASSESSMENT_PAUSED'
    );
  }
  if (assessment.status !== 'in_progress' || assessment.stage !== 'theory') {
    throw new HttpError(
      400,
      'Assessment is not currently accepting theory answers.',
      'INVALID_STAGE'
    );
  }
  if (!assessment.currentPendingQuestion) {
    throw new HttpError(
      409,
      'No pending theory question is active. Refresh or resume assessment.',
      'NO_PENDING_QUESTION'
    );
  }

  const [sprint, topics, existingAnswers] = await Promise.all([
    Sprint.findById(assessment.sprintId),
    Topic.find({ sprintId: assessment.sprintId }).sort({ order: 1 }),
    Answer.find({ assessmentId: assessment._id }).sort({ sequenceNumber: 1 }),
  ]);

  if (!sprint || topics.length === 0) {
    throw new HttpError(500, 'Sprint configuration not found.', 'SPRINT_MISSING');
  }

  const pending = assessment.currentPendingQuestion;
  const nextSeq = existingAnswers.length + 1;
  const now = new Date();

  const savedAnswer = await Answer.create({
    assessmentId: assessment._id,
    studentId: student._id,
    stage: 'theory',
    sequenceNumber: nextSeq,
    topicIds: pending.topicIds,
    isFollowUp: pending.isFollowUp,
    parentAnswerId: pending.parentAnswerId,
    questionText: pending.questionText,
    inputMode: payload.inputMode,
    voiceRetryCount: payload.voiceRetryCount,
    sttFailureReason: payload.sttFailureReason ?? null,
    transcriptText: payload.transcriptText.trim(),
    aiMicroEvaluation: null,
    savedAt: now,
  });

  assessment.currentPendingQuestion = null;
  assessment.lastSavedAt = now;
  await assessment.save();

  return runTheoryEvaluationStep({
    assessment,
    sprint,
    topics,
    latestAnswer: savedAnswer,
    priorAnswers: existingAnswers,
    targetTopicIds: pending.topicIds,
  });
}

async function ensurePracticalTaskCreated(assessmentId: string): Promise<void> {
  const existingTask = await PracticalTask.findOne({ assessmentId });
  if (existingTask) return;

  const existingPromise = inFlightPracticalTasks.get(assessmentId);
  if (existingPromise) {
    return existingPromise;
  }

  const work = (async () => {
    const [assessment, existingCheck] = await Promise.all([
      Assessment.findById(assessmentId),
      PracticalTask.findOne({ assessmentId }),
    ]);
    if (!assessment || existingCheck || assessment.stage !== 'practical') {
      return;
    }

    const [sprint, topics, theoryAnswers] = await Promise.all([
      Sprint.findById(assessment.sprintId),
      Topic.find({ sprintId: assessment.sprintId }).sort({ order: 1 }),
      Answer.find({ assessmentId: assessment._id, stage: 'theory' }).sort({ sequenceNumber: 1 }),
    ]);

    if (!sprint || topics.length === 0) {
      throw new HttpError(500, 'Sprint configuration not found.', 'SPRINT_MISSING');
    }

    const generated = await generatePracticalTask({
      sprint,
      topics,
      topicProgress: assessment.topicProgress,
      theoryAnswers,
    });

    const raceCheck = await PracticalTask.findOne({ assessmentId: assessment._id });
    if (raceCheck) return;

    const topicIds = mapTopicCodesToIds(generated.targetTopicCodes, topics);
    const createdTask = await PracticalTask.create({
      assessmentId: assessment._id,
      sprintId: sprint._id,
      topicIds,
      taskType: generated.taskType,
      title: generated.title,
      prompt: generated.prompt,
      requirements: generated.requirements,
      requiresZipUpload: generated.requiresZipUpload,
      staticEvaluationCriteria: generated.staticEvaluationCriteria,
      status: 'assigned',
    });

    if (!createdTask.requiresZipUpload && generated.openingQuestion) {
      assessment.currentPendingQuestion = {
        stage: 'practical',
        questionText: generated.openingQuestion,
        topicIds,
        isFollowUp: false,
        parentAnswerId: null,
        generatedAt: new Date(),
      };
    } else {
      assessment.currentPendingQuestion = null;
    }

    assessment.status = 'in_progress';
    assessment.geminiOutagePauseInfo = null;
    assessment.lastSavedAt = new Date();
    await assessment.save();
  })().finally(() => {
    inFlightPracticalTasks.delete(assessmentId);
  });

  inFlightPracticalTasks.set(assessmentId, work);
  return work;
}

export async function startPracticalStage(student: IStudent, assessmentId: string) {
  if (!mongoose.isValidObjectId(assessmentId)) {
    throw new HttpError(400, 'Invalid assessment identifier.', 'INVALID_ASSESSMENT_ID');
  }

  const assessment = await Assessment.findOne({
    _id: assessmentId,
    studentId: student._id,
  });

  if (!assessment) {
    throw new HttpError(404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }
  if (assessment.stage !== 'practical') {
    throw new HttpError(400, 'Assessment is not in practical stage.', 'INVALID_STAGE');
  }

  const existingTask = await PracticalTask.findOne({ assessmentId: assessment._id });
  if (existingTask) {
    return hydrateAssessmentState(assessment);
  }

  try {
    await ensurePracticalTaskCreated(String(assessment._id));
    const refreshed = await Assessment.findById(assessment._id);
    return hydrateAssessmentState(refreshed ?? assessment);
  } catch (err) {
    if (err instanceof GeminiOutageError) {
      await pauseAssessmentOnGeminiOutage(assessment, 'practical_task_generation', err);
    }
    throw err;
  }
}

async function runStaticZipAnalysisStep(params: {
  assessment: IAssessment;
  sprint: ISprint;
  topics: ITopic[];
  taskId: Types.ObjectId;
  submissionId: Types.ObjectId;
  zipBuffer: Buffer;
  precomputedInspection?: ZipInspectionResult;
}) {
  const { assessment, sprint, topics, taskId, submissionId, zipBuffer, precomputedInspection } = params;
  const [task, submission] = await Promise.all([
    PracticalTask.findById(taskId),
    Submission.findById(submissionId),
  ]);

  if (!task || !submission) {
    throw new HttpError(404, 'Practical task or submission not found.', 'SUBMISSION_NOT_FOUND');
  }

  try {
    // Reuse inspection from upload when available; otherwise extract source strings safely in memory
    const inspection =
      precomputedInspection ?? (await inspectZipBufferSafely(zipBuffer, sprint.supportedLanguages));

    const analysis = await analyzeSubmittedCodeStatically({
      sprint,
      topics,
      task,
      projectTreeSummary: inspection.projectTreeSummary,
      analyzedFiles: inspection.analyzedFiles,
      skippedFiles: inspection.skippedFiles,
    });

    submission.staticAnalysisFindings = {
      confirmed: analysis.confirmed,
      inferredOrUncertain: analysis.inferredOrUncertain,
      requirementCoverage: analysis.requirementCoverage,
      codeQualityNotes: analysis.codeQualityNotes,
    };
    submission.zipLifecycleStatus = 'analyzed_pending_report';

    task.status = 'submitted';

    assessment.status = 'in_progress';
    assessment.geminiOutagePauseInfo = null;
    assessment.currentPendingQuestion = {
      stage: 'practical',
      questionText: analysis.followUpQuestion,
      topicIds: task.topicIds,
      isFollowUp: false,
      parentAnswerId: null,
      generatedAt: new Date(),
    };
    assessment.lastSavedAt = new Date();

    await Promise.all([submission.save(), task.save(), assessment.save()]);

    return hydrateAssessmentState(assessment, { sprint, topics });
  } catch (err) {
    if (err instanceof GeminiOutageError) {
      await pauseAssessmentOnGeminiOutage(assessment, 'zip_static_analysis', err);
    }
    throw err;
  }
}

export async function submitPracticalGitRepo(
  student: IStudent,
  assessmentId: string,
  repoUrl: string
) {
  const trimmed = repoUrl.trim().replace(/\.git\/?$/i, '').replace(/\/+$/, '');
  const match = trimmed.match(/^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/i);
  if (!match) {
    throw new HttpError(
      400,
      'Please provide a valid public GitHub repository URL (e.g., https://github.com/username/repo).',
      'INVALID_GIT_REPO_URL'
    );
  }

  const [, owner, repo] = match;
  const zipballUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zipball`;

  let response: Response;
  try {
    response = await fetch(zipballUrl, {
      headers: {
        'User-Agent': 'MockMate-Backend',
        Accept: 'application/vnd.github+json',
      },
      redirect: 'follow',
    });
  } catch {
    throw new HttpError(
      502,
      'Could not reach GitHub to download the repository. Please check your connection or upload a ZIP instead.',
      'GIT_FETCH_FAILED'
    );
  }

  if (!response.ok) {
    throw new HttpError(
      400,
      `Could not download repository (${response.status}). Make sure the GitHub repository exists and is public.`,
      'GIT_REPO_UNAVAILABLE'
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  return uploadPracticalZip(student, assessmentId, {
    originalname: `${owner}-${repo}.zip`,
    buffer,
    size: buffer.length,
  });
}

export async function uploadPracticalZip(
  student: IStudent,
  assessmentId: string,
  file: { originalname: string; buffer: Buffer; size: number }
) {
  if (!mongoose.isValidObjectId(assessmentId)) {
    throw new HttpError(400, 'Invalid assessment identifier.', 'INVALID_ASSESSMENT_ID');
  }

  if (!file.originalname.toLowerCase().endsWith('.zip')) {
    throw new HttpError(400, 'Only .zip archive files are accepted.', 'INVALID_FILE_TYPE');
  }

  const assessment = await Assessment.findOne({
    _id: assessmentId,
    studentId: student._id,
  });

  if (!assessment) {
    throw new HttpError(404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }
  if (assessment.status !== 'in_progress' || assessment.stage !== 'practical') {
    throw new HttpError(
      400,
      'ZIP upload is only available during an active practical assessment.',
      'INVALID_STAGE'
    );
  }

  const [sprint, topics, task] = await Promise.all([
    Sprint.findById(assessment.sprintId),
    Topic.find({ sprintId: assessment.sprintId }).sort({ order: 1 }),
    PracticalTask.findOne({ assessmentId: assessment._id }),
  ]);

  if (!sprint || topics.length === 0 || !task) {
    throw new HttpError(400, 'Practical task has not been assigned yet.', 'TASK_NOT_ASSIGNED');
  }
  if (!task.requiresZipUpload) {
    throw new HttpError(
      400,
      'The assigned practical task does not require a ZIP upload.',
      'ZIP_NOT_REQUIRED'
    );
  }

  let inspection;
  try {
    inspection = await inspectZipBufferSafely(file.buffer, sprint.supportedLanguages);
  } catch (err) {
    if (err instanceof ZipValidationError) {
      throw new HttpError(400, err.message, 'ZIP_VALIDATION_FAILED');
    }
    throw err;
  }

  const objectKey = `assessments/${String(assessment._id)}/submissions/${Date.now()}-${inspection.sha256.slice(0, 12)}.zip`;
  const [, submission] = await Promise.all([
    putPrivateObject(objectKey, file.buffer, 'application/zip'),
    Submission.create({
      assessmentId: assessment._id,
      practicalTaskId: task._id,
      studentId: student._id,
      originalFilename: file.originalname,
      sizeBytes: inspection.sizeBytes,
      sha256: inspection.sha256,
      r2ObjectKey: objectKey,
      zipLifecycleStatus: 'uploaded_pending_analysis',
      deletedFromR2At: null,
      projectTreeSummary: inspection.projectTreeSummary,
      analyzedFiles: inspection.analyzedFiles.map((f) => ({
        path: f.path,
        sizeBytes: f.sizeBytes,
        truncated: f.truncated,
      })),
      skippedFiles: inspection.skippedFiles,
      staticAnalysisFindings: null,
    }),
  ]);

  return runStaticZipAnalysisStep({
    assessment,
    sprint,
    topics,
    taskId: task._id as Types.ObjectId,
    submissionId: submission._id as Types.ObjectId,
    zipBuffer: file.buffer,
    precomputedInspection: inspection,
  });
}

async function runPracticalEvaluationStep(params: {
  assessment: IAssessment;
  sprint: ISprint;
  topics: ITopic[];
  latestAnswer: IAnswer;
  priorPracticalAnswers: IAnswer[];
  targetTopicIds: Types.ObjectId[];
}) {
  const { assessment, sprint, topics, latestAnswer, priorPracticalAnswers, targetTopicIds } = params;
  const [task, submission] = await Promise.all([
    PracticalTask.findOne({ assessmentId: assessment._id }),
    Submission.findOne({ assessmentId: assessment._id }).sort({ createdAt: -1 }),
  ]);

  if (!task) {
    throw new HttpError(404, 'Practical task not found.', 'TASK_NOT_FOUND');
  }

  const idToCode = new Map(topics.map((t) => [String(t._id), t.code]));
  const targetTopicCodes = targetTopicIds
    .map((id) => idToCode.get(String(id)))
    .filter((c): c is string => Boolean(c));

  try {
    const decision = await evaluatePracticalAnswerAndDecideNext({
      sprint,
      topics,
      task,
      staticFindings: submission?.staticAnalysisFindings ?? null,
      topicProgress: assessment.topicProgress,
      practicalAnswers: priorPracticalAnswers,
      latestAnswer: {
        sequenceNumber: latestAnswer.sequenceNumber,
        questionText: latestAnswer.questionText,
        transcriptText: latestAnswer.transcriptText,
        targetTopicCodes,
        isFollowUp: latestAnswer.isFollowUp,
      },
    });

    latestAnswer.aiMicroEvaluation = decision.microEvaluation;

    assessment.topicProgress = applyTopicUpdates(
      assessment.topicProgress,
      decision.topicUpdates,
      targetTopicIds
    );
    assessment.geminiOutagePauseInfo = null;
    assessment.status = 'in_progress';
    assessment.lastSavedAt = new Date();

    let saveTaskPromise: Promise<unknown> = Promise.resolve();
    if (decision.shouldConcludePractical) {
      assessment.stage = 'evaluating';
      assessment.currentPendingQuestion = null;
      task.status = 'evaluated';
      saveTaskPromise = task.save();
    } else if (decision.nextQuestion) {
      const nextTopicIds = mapTopicCodesToIds(decision.nextQuestion.targetTopicCodes, topics);
      assessment.currentPendingQuestion = {
        stage: 'practical',
        questionText: decision.nextQuestion.questionText,
        topicIds: nextTopicIds,
        isFollowUp: decision.nextQuestion.isFollowUp,
        parentAnswerId: decision.nextQuestion.isFollowUp
          ? (latestAnswer._id as Types.ObjectId)
          : null,
        generatedAt: new Date(),
      };
    }

    await Promise.all([latestAnswer.save(), saveTaskPromise, assessment.save()]);
    return hydrateAssessmentState(assessment, { sprint, topics });
  } catch (err) {
    if (err instanceof GeminiOutageError) {
      await pauseAssessmentOnGeminiOutage(assessment, 'practical_evaluation', err);
    }
    throw err;
  }
}

export async function skipPracticalStage(
  student: IStudent,
  assessmentId: string
) {
  const assessment = await Assessment.findOne({
    _id: assessmentId,
    studentId: student._id,
  });
  if (!assessment) {
    throw new HttpError(404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }
  if (assessment.status !== 'in_progress') {
    throw new HttpError(400, 'Assessment is not active.', 'ASSESSMENT_NOT_ACTIVE');
  }
  if (assessment.stage !== 'practical') {
    throw new HttpError(400, 'Assessment is not in practical stage.', 'INVALID_STAGE');
  }

  const lastAnswer = await Answer.findOne({ assessmentId: assessment._id }).sort({
    sequenceNumber: -1,
  });
  const nextSeq = (lastAnswer?.sequenceNumber ?? 0) + 1;

  await Answer.create({
    assessmentId: assessment._id,
    stage: 'practical',
    sequenceNumber: nextSeq,
    questionText: 'Practical Task',
    inputMode: 'text_fallback_after_stt_failure',
    transcriptText: '[Skipped by student — indicated unable to complete practical task]',
    aiMicroEvaluation: {
      understandingSignal: 'none',
      reasoningNotes: 'Student chose "I can\'t do this / Skip" on the practical task.',
    },
    savedAt: new Date(),
  });

  return finalizeAssessment(student, assessmentId);
}

export async function submitPracticalAnswer(
  student: IStudent,
  assessmentId: string,
  payload: {
    transcriptText: string;
    inputMode: AnswerInputMode;
    voiceRetryCount: 0 | 1;
    sttFailureReason?: string;
  }
) {
  if (!mongoose.isValidObjectId(assessmentId)) {
    throw new HttpError(400, 'Invalid assessment identifier.', 'INVALID_ASSESSMENT_ID');
  }

  const assessment = await Assessment.findOne({
    _id: assessmentId,
    studentId: student._id,
  });

  if (!assessment) {
    throw new HttpError(404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }
  if (assessment.status === 'failed_outage_paused') {
    throw new HttpError(
      409,
      'Assessment is paused due to a temporary AI outage. Resume assessment first.',
      'ASSESSMENT_PAUSED'
    );
  }
  if (assessment.status !== 'in_progress' || assessment.stage !== 'practical') {
    throw new HttpError(
      400,
      'Assessment is not currently accepting practical answers.',
      'INVALID_STAGE'
    );
  }
  if (!assessment.currentPendingQuestion) {
    throw new HttpError(
      409,
      'No practical question is currently active.',
      'NO_PENDING_QUESTION'
    );
  }

  const [sprint, topics, allAnswers] = await Promise.all([
    Sprint.findById(assessment.sprintId),
    Topic.find({ sprintId: assessment.sprintId }).sort({ order: 1 }),
    Answer.find({ assessmentId: assessment._id }).sort({ sequenceNumber: 1 }),
  ]);

  if (!sprint || topics.length === 0) {
    throw new HttpError(500, 'Sprint configuration not found.', 'SPRINT_MISSING');
  }

  const pending = assessment.currentPendingQuestion;
  const nextSeq = allAnswers.length + 1;
  const now = new Date();

  const savedAnswer = await Answer.create({
    assessmentId: assessment._id,
    studentId: student._id,
    stage: 'practical',
    sequenceNumber: nextSeq,
    topicIds: pending.topicIds,
    isFollowUp: pending.isFollowUp,
    parentAnswerId: pending.parentAnswerId,
    questionText: pending.questionText,
    inputMode: payload.inputMode,
    voiceRetryCount: payload.voiceRetryCount,
    sttFailureReason: payload.sttFailureReason ?? null,
    transcriptText: payload.transcriptText.trim(),
    aiMicroEvaluation: null,
    savedAt: now,
  });

  assessment.currentPendingQuestion = null;
  assessment.lastSavedAt = now;
  await assessment.save();

  const priorPracticalAnswers = allAnswers.filter((a) => a.stage === 'practical');

  return runPracticalEvaluationStep({
    assessment,
    sprint,
    topics,
    latestAnswer: savedAnswer,
    priorPracticalAnswers,
    targetTopicIds: pending.topicIds,
  });
}

export async function resumePausedAssessment(student: IStudent, assessmentId: string) {
  if (!mongoose.isValidObjectId(assessmentId)) {
    throw new HttpError(400, 'Invalid assessment identifier.', 'INVALID_ASSESSMENT_ID');
  }

  const assessment = await Assessment.findOne({
    _id: assessmentId,
    studentId: student._id,
  });

  if (!assessment) {
    throw new HttpError(404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }
  if (assessment.status === 'in_progress') {
    return hydrateAssessmentState(assessment);
  }
  if (assessment.status !== 'failed_outage_paused') {
    throw new HttpError(400, 'Assessment is already completed.', 'ASSESSMENT_COMPLETED');
  }

  const [sprint, topics, allAnswers] = await Promise.all([
    Sprint.findById(assessment.sprintId),
    Topic.find({ sprintId: assessment.sprintId }).sort({ order: 1 }),
    Answer.find({ assessmentId: assessment._id }).sort({ sequenceNumber: 1 }),
  ]);

  if (!sprint || topics.length === 0) {
    throw new HttpError(500, 'Sprint configuration not found.', 'SPRINT_MISSING');
  }

  const pausedStep = assessment.geminiOutagePauseInfo?.step;

  if (assessment.stage === 'theory' && !assessment.currentPendingQuestion && allAnswers.length > 0) {
    const latestAnswer = allAnswers[allAnswers.length - 1];
    const priorAnswers = allAnswers.slice(0, -1);

    return runTheoryEvaluationStep({
      assessment,
      sprint,
      topics,
      latestAnswer,
      priorAnswers,
      targetTopicIds: latestAnswer.topicIds,
    });
  }

  if (assessment.stage === 'practical' && pausedStep === 'practical_task_generation') {
    assessment.status = 'in_progress';
    assessment.geminiOutagePauseInfo = null;
    await assessment.save();
    return startPracticalStage(student, String(assessment._id));
  }

  if (assessment.stage === 'practical' && pausedStep === 'zip_static_analysis') {
    const submission = await Submission.findOne({
      assessmentId: assessment._id,
      zipLifecycleStatus: 'uploaded_pending_analysis',
    }).sort({ createdAt: -1 });

    if (submission) {
      const zipBuffer = await getPrivateObject(submission.r2ObjectKey);
      return runStaticZipAnalysisStep({
        assessment,
        sprint,
        topics,
        taskId: submission.practicalTaskId,
        submissionId: submission._id as Types.ObjectId,
        zipBuffer,
      });
    }
  }

  if (
    assessment.stage === 'practical' &&
    pausedStep === 'practical_evaluation' &&
    !assessment.currentPendingQuestion
  ) {
    const practicalAnswers = allAnswers.filter((a) => a.stage === 'practical');
    if (practicalAnswers.length > 0) {
      const latestAnswer = practicalAnswers[practicalAnswers.length - 1];
      const priorPractical = practicalAnswers.slice(0, -1);
      return runPracticalEvaluationStep({
        assessment,
        sprint,
        topics,
        latestAnswer,
        priorPracticalAnswers: priorPractical,
        targetTopicIds: latestAnswer.topicIds,
      });
    }
  }

  if (
    assessment.stage === 'evaluating' &&
    pausedStep === 'final_evaluation'
  ) {
    assessment.status = 'in_progress';
    assessment.geminiOutagePauseInfo = null;
    await assessment.save();
    return finalizeAssessment(student, String(assessment._id));
  }

  assessment.status = 'in_progress';
  assessment.geminiOutagePauseInfo = null;
  assessment.lastSavedAt = new Date();
  await assessment.save();

  return hydrateAssessmentState(assessment);
}

export async function finalizeAssessment(student: IStudent, assessmentId: string) {
  if (!mongoose.isValidObjectId(assessmentId)) {
    throw new HttpError(400, 'Invalid assessment identifier.', 'INVALID_ASSESSMENT_ID');
  }

  const assessment = await Assessment.findOne({
    _id: assessmentId,
    studentId: student._id,
  });

  if (!assessment) {
    throw new HttpError(404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }

  if (assessment.stage === 'completed') {
    const existingReport = await Report.findOne({
      assessmentId: assessment._id,
      studentId: student._id,
    });
    if (existingReport) {
      return {
        reportId: String(existingReport._id),
        preliminaryResult: existingReport.preliminaryResult,
        state: await hydrateAssessmentState(assessment),
      };
    }
  }

  if (assessment.stage !== 'evaluating') {
    throw new HttpError(
      400,
      'Assessment must complete both Theory and Practical stages before final evaluation.',
      'INVALID_STAGE_FOR_FINALIZE'
    );
  }

  const [sprint, topics, allAnswers, practicalTasks, submissions] = await Promise.all([
    Sprint.findById(assessment.sprintId),
    Topic.find({ sprintId: assessment.sprintId }).sort({ order: 1 }),
    Answer.find({ assessmentId: assessment._id }).sort({ sequenceNumber: 1 }),
    PracticalTask.find({ assessmentId: assessment._id }).sort({ createdAt: 1 }),
    Submission.find({ assessmentId: assessment._id }).sort({ createdAt: -1 }),
  ]);

  if (!sprint || topics.length === 0) {
    throw new HttpError(500, 'Sprint configuration not found.', 'SPRINT_MISSING');
  }

  // Step 1: Ensure MongoDB Report document exists (create via Gemini if not yet saved)
  let report = await Report.findOne({ assessmentId: assessment._id });

  if (!report) {
    try {
      const endedEarlyFromStage =
        typeof assessment.evaluationState?.endedEarlyFromStage === 'string'
          ? assessment.evaluationState.endedEarlyFromStage
          : null;

      const evaluated = await generateFinalEvaluationReport({
        sprint,
        topics,
        topicProgress: assessment.topicProgress,
        answers: allAnswers,
        practicalTasks,
        submissions,
        attemptNumber: assessment.attemptNumber,
        endedEarlyFromStage,
      });

      const theoryAnswersCount = allAnswers.filter((a) => a.stage === 'theory').length;

      report = await Report.create({
        assessmentId: assessment._id,
        studentId: student._id,
        sprintId: sprint._id,
        bridgeonIdSnapshot: student.bridgeonId,
        studentNameSnapshot: student.name,
        gradeSnapshot: student.grade,
        sprintTitleSnapshot: sprint.title,
        cycleNumber: assessment.cycleNumber,
        attemptNumber: assessment.attemptNumber,
        preliminaryResult: evaluated.preliminaryResult,
        theoryResults: {
          summary: evaluated.theoryResults.summary,
          totalQuestions: theoryAnswersCount,
          strengths: evaluated.theoryResults.strengths,
          gaps: evaluated.theoryResults.gaps,
        },
        practicalResults: {
          summary: evaluated.practicalResults.summary,
          tasksEvaluated: practicalTasks.length,
          zipSubmitted: submissions.length > 0,
          implementationFeedback: evaluated.practicalResults.implementationFeedback,
        },
        topicRatings: evaluated.normalizedTopicRatings,
        weightingAndThreshold: evaluated.weightingAndThreshold,
        overallSummary: evaluated.overallSummary,
        evaluationReasoning: evaluated.evaluationReasoning,
        strengths: evaluated.strengths,
        weaknesses: evaluated.weaknesses,
        revisionRecommendations: evaluated.revisionRecommendations,
        assumptionsAndLimitations: evaluated.assumptionsAndLimitations,
        pdfR2Key: null,
        pdfGeneratedAt: null,
      });
    } catch (err) {
      // Retain any uploaded ZIP until recovery succeeds
      await Submission.updateMany(
        {
          assessmentId: assessment._id,
          zipLifecycleStatus: { $ne: 'deleted_after_report' },
        },
        { $set: { zipLifecycleStatus: 'retained_for_recovery' } }
      );

      if (err instanceof GeminiOutageError) {
        await pauseAssessmentOnGeminiOutage(assessment, 'final_evaluation', err);
      }
      throw err;
    }
  }

  // Step 2: Generate PDF & store privately if not yet stored
  if (!report.pdfR2Key) {
    try {
      const pdfBuffer = await generateReportPdfBuffer(report, allAnswers);
      const pdfKey = `reports/${String(student._id)}/${String(report._id)}.pdf`;
      await putPrivateObject(pdfKey, pdfBuffer, 'application/pdf');
      report.pdfR2Key = pdfKey;
      report.pdfGeneratedAt = new Date();
      await report.save();
    } catch {
      await Submission.updateMany(
        {
          assessmentId: assessment._id,
          zipLifecycleStatus: { $ne: 'deleted_after_report' },
        },
        { $set: { zipLifecycleStatus: 'retained_for_recovery' } }
      );
      throw new HttpError(
        503,
        'PDF report generation failed temporarily. Your transcripts and uploaded ZIP have been retained safely — click Retry Final Evaluation.',
        'REPORT_GENERATION_FAILED'
      );
    }
  }

  // Step 3: ONLY AFTER report DB save AND PDF storage succeed, delete ZIP files immediately
  await Promise.all(
    submissions.map(async (sub) => {
      if (sub.zipLifecycleStatus !== 'deleted_after_report' && sub.r2ObjectKey) {
        await deletePrivateObject(sub.r2ObjectKey);
        sub.zipLifecycleStatus = 'deleted_after_report';
        sub.deletedFromR2At = new Date();
        await sub.save();
      }
    })
  );

  // Step 4: Mark assessment completed and update student lifecycle rules idempotently
  const now = new Date();
  const wasNotCompleted = assessment.status !== 'completed';

  assessment.stage = 'completed';
  assessment.status = 'completed';
  assessment.completedAt = assessment.completedAt ?? now;
  assessment.geminiOutagePauseInfo = null;
  assessment.lastSavedAt = now;
  await assessment.save();

  if (wasNotCompleted) {
    if (report.preliminaryResult === 'PASS') {
      student.sprintCompletionStatus = 'passed_mockmate_pending_mentor';
      student.mentorReviewStatus = 'pending';
      student.attemptUnlockAt = null;
    } else if (assessment.attemptNumber === 1) {
      student.sprintCompletionStatus = 'in_progress';
      student.attemptUnlockAt = null;
    } else {
      student.sprintCompletionStatus = 'in_progress';
      student.attemptUnlockAt = null;
    }
    await student.save();
  }

  return {
    reportId: String(report._id),
    preliminaryResult: report.preliminaryResult,
    state: await hydrateAssessmentState(assessment),
  };
}

export async function endAssessmentEarlyAndEvaluate(
  student: IStudent,
  assessmentId: string
) {
  if (!mongoose.isValidObjectId(assessmentId)) {
    throw new HttpError(400, 'Invalid assessment identifier.', 'INVALID_ASSESSMENT_ID');
  }

  const assessment = await Assessment.findOne({
    _id: assessmentId,
    studentId: student._id,
  });

  if (!assessment) {
    throw new HttpError(404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }

  if (assessment.stage === 'completed') {
    return finalizeAssessment(student, assessmentId);
  }

  if (assessment.stage === 'aborted_technical') {
    throw new HttpError(
      400,
      'This assessment cannot be evaluated because it was aborted.',
      'INVALID_STAGE_FOR_EARLY_END'
    );
  }

  if (assessment.stage !== 'evaluating') {
    const previousStage = assessment.stage;
    assessment.stage = 'evaluating';
    assessment.status = 'in_progress';
    assessment.currentPendingQuestion = null;
    assessment.geminiOutagePauseInfo = null;
    assessment.evaluationState = {
      ...(assessment.evaluationState ?? {}),
      endedEarlyByStudent: true,
      endedEarlyFromStage: previousStage,
      endedEarlyAt: new Date().toISOString(),
    };
    assessment.lastSavedAt = new Date();
    await assessment.save();
  }

  return finalizeAssessment(student, assessmentId);
}

export async function createLiveTokenForAssessment(
  student: IStudent,
  assessmentId: string
) {
  if (!mongoose.isValidObjectId(assessmentId)) {
    throw new HttpError(400, 'Invalid assessment identifier.', 'INVALID_ASSESSMENT_ID');
  }

  const assessment = await Assessment.findOne({
    _id: assessmentId,
    studentId: student._id,
  });

  if (!assessment) {
    throw new HttpError(404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }

  if (assessment.stage !== 'theory' && assessment.stage !== 'practical') {
    throw new HttpError(
      400,
      'Live voice session is only active during theory or practical stages.',
      'INVALID_STAGE_FOR_LIVE'
    );
  }

  const [sprint, topics, previousAnswers, practicalTask, latestSubmission] =
    await Promise.all([
      Sprint.findById(assessment.sprintId),
      Topic.find({ sprintId: assessment.sprintId }).sort({ order: 1 }),
      Answer.find({ assessmentId: assessment._id }).sort({ sequenceNumber: 1 }),
      PracticalTask.findOne({ assessmentId: assessment._id }),
      Submission.findOne({ assessmentId: assessment._id }).sort({ createdAt: -1 }),
    ]);

  if (!sprint || topics.length === 0) {
    throw new HttpError(500, 'Sprint configuration not found.', 'SPRINT_MISSING');
  }

  try {
    const tokenInfo = await createEphemeralLiveSessionToken({
      studentName: student.name,
      sprint,
      topics,
      stage: assessment.stage,
      topicProgress: assessment.topicProgress,
      previousAnswers,
      practicalTask,
      latestSubmission,
    });

    if (assessment.status === 'failed_outage_paused') {
      assessment.status = 'in_progress';
      assessment.geminiOutagePauseInfo = null;
      await assessment.save();
    }

    return tokenInfo;
  } catch (err) {
    if (err instanceof GeminiOutageError) {
      throw new HttpError(503, err.message, 'GEMINI_LIVE_UNAVAILABLE');
    }
    throw err;
  }
}

export async function saveLiveInterviewTurn(
  student: IStudent,
  assessmentId: string,
  payload: {
    questionText?: string;
    transcriptText?: string;
    nextPendingQuestionText?: string;
    inputMode?: AnswerInputMode;
    completeStage?: 'theory' | 'practical';
    topicAssessments?: {
      topicCode: string;
      coverageMode: 'unassessed' | 'direct' | 'indirect';
      notes: string;
    }[];
  }
) {
  if (!mongoose.isValidObjectId(assessmentId)) {
    throw new HttpError(400, 'Invalid assessment identifier.', 'INVALID_ASSESSMENT_ID');
  }

  const assessment = await Assessment.findOne({
    _id: assessmentId,
    studentId: student._id,
  });

  if (!assessment) {
    throw new HttpError(404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
  }

  if (assessment.stage !== 'theory' && assessment.stage !== 'practical') {
    return hydrateAssessmentState(assessment);
  }

  const now = new Date();
  const [topics, existingAnswers] = await Promise.all([
    Topic.find({ sprintId: assessment.sprintId }).sort({ order: 1 }),
    Answer.find({ assessmentId: assessment._id }).sort({ sequenceNumber: 1 }),
  ]);

  if (payload.transcriptText && payload.transcriptText.trim().length > 0) {
    const qText =
      payload.questionText?.trim() ||
      assessment.currentPendingQuestion?.questionText ||
      'Live Technical Interview Question';
    const nextSeq = existingAnswers.length + 1;

    await Answer.create({
      assessmentId: assessment._id,
      studentId: student._id,
      stage: assessment.stage,
      sequenceNumber: nextSeq,
      topicIds: assessment.currentPendingQuestion?.topicIds ?? [],
      isFollowUp: false,
      parentAnswerId: null,
      questionText: qText,
      inputMode: payload.inputMode ?? 'voice',
      voiceRetryCount: 0,
      sttFailureReason: null,
      transcriptText: payload.transcriptText.trim(),
      aiMicroEvaluation: null,
      savedAt: now,
    });
  }

  if (payload.topicAssessments && payload.topicAssessments.length > 0) {
    const directTopicIds = topics
      .filter((t) =>
        payload.topicAssessments!.some(
          (ta) =>
            ta.topicCode.toLowerCase() === t.code.toLowerCase() &&
            ta.coverageMode === 'direct'
        )
      )
      .map((t) => t._id as Types.ObjectId);

    assessment.topicProgress = applyTopicUpdates(
      assessment.topicProgress,
      payload.topicAssessments.map((t) => ({
        topicCode: t.topicCode,
        coverageMode: t.coverageMode,
        interimNotes: t.notes,
      })),
      directTopicIds
    );
  }

  if (payload.completeStage === 'theory' && assessment.stage === 'theory') {
    assessment.stage = 'practical';
    assessment.currentPendingQuestion = null;
  } else if (payload.completeStage === 'practical' && assessment.stage === 'practical') {
    assessment.stage = 'evaluating';
    assessment.currentPendingQuestion = null;
    await PracticalTask.updateMany(
      { assessmentId: assessment._id },
      { $set: { status: 'evaluated' } }
    );
  } else if (payload.nextPendingQuestionText?.trim()) {
    assessment.currentPendingQuestion = {
      stage: assessment.stage,
      questionText: payload.nextPendingQuestionText.trim(),
      topicIds: assessment.currentPendingQuestion?.topicIds ?? [],
      isFollowUp: true,
      parentAnswerId: null,
      generatedAt: now,
    };
  }

  assessment.status = 'in_progress';
  assessment.geminiOutagePauseInfo = null;
  assessment.lastSavedAt = now;
  await assessment.save();

  if (payload.completeStage === 'theory' && assessment.stage === 'practical') {
    // Pre-warm Stage 2 practical task immediately while UI transitions
    void ensurePracticalTaskCreated(String(assessment._id)).catch(() => undefined);
  }

  return hydrateAssessmentState(assessment);
}
