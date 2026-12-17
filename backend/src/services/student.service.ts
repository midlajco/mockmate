import mongoose from 'mongoose';
import {
  Assessment,
  Report,
  Sprint,
  Topic,
  type IStudent,
} from '../models/index.js';
import { HttpError } from './auth.service.js';

const MAX_ATTEMPTS_PER_CYCLE = 5;

export async function reconcileManualMentorUpdate(student: IStudent): Promise<IStudent> {
  // If staff manually updated mentorReviewStatus to 'failed' in MongoDB after a MockMate pass,
  // automatically grant two fresh MockMate attempts in a new cycle while preserving history.
  if (
    student.mentorReviewStatus === 'failed' &&
    student.sprintCompletionStatus === 'passed_mockmate_pending_mentor'
  ) {
    student.currentCycleNumber += 1;
    student.attemptsUsedInCycle = 0;
    student.attemptUnlockAt = null;
    student.sprintCompletionStatus = 'in_progress';
    await student.save();
  }

  // If staff manually marked mentorReviewStatus = 'passed' in MongoDB, align sprint completion status.
  if (
    student.mentorReviewStatus === 'passed' &&
    student.sprintCompletionStatus !== 'completed'
  ) {
    student.sprintCompletionStatus = 'completed';
    if (!student.mentorReviewUpdatedAt) {
      student.mentorReviewUpdatedAt = new Date();
    }
    await student.save();
  }

  return student;
}

export async function getStudentDashboardData(studentInput: IStudent) {
  const student = await reconcileManualMentorUpdate(studentInput);
  const now = new Date();

  let sprint = student.currentSprintId
    ? await Sprint.findById(student.currentSprintId).lean()
    : null;

  if (!sprint) {
    sprint = await Sprint.findOne().sort({ order: 1 }).lean();
    if (!sprint) {
      throw new HttpError(
        404,
        'No sprints are available yet. Ask an admin to add a sprint.',
        'SPRINT_NOT_FOUND'
      );
    }
    student.currentSprintId = sprint._id;
    await student.save();
  }

  const [topics, assessments, reports] = await Promise.all([
    Topic.find({ sprintId: sprint._id }).sort({ order: 1 }).lean(),
    Assessment.find({ studentId: student._id })
      .populate('sprintId', 'title code')
      .sort({ createdAt: -1 })
      .lean(),
    Report.find({ studentId: student._id })
      .select(
        'assessmentId sprintId sprintTitleSnapshot cycleNumber attemptNumber preliminaryResult preliminaryDisclosure overallSummary revisionRecommendations pdfR2Key createdAt'
      )
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const activeAssessment =
    assessments.find((a) => {
      const assessmentSprintId =
        typeof a.sprintId === 'object' && a.sprintId !== null && '_id' in a.sprintId
          ? String((a.sprintId as { _id: unknown })._id)
          : String(a.sprintId);
      return (
        assessmentSprintId === String(sprint._id) &&
        (a.status === 'in_progress' || a.status === 'failed_outage_paused')
      );
    }) ?? null;

  const reportByAssessmentId = new Map(
    reports.map((r) => [String(r.assessmentId), r])
  );

  const latestReport = reports[0] ?? null;
  const latestCurrentSprintReport =
    reports.find((r) => String(r.sprintId) === String(sprint._id)) ?? null;

  const maxAttempts = student.maxAttemptsPerCycle ?? MAX_ATTEMPTS_PER_CYCLE;
  const attemptsRemaining = Math.max(
    0,
    maxAttempts - student.attemptsUsedInCycle
  );

  const isCooldownActive = Boolean(
    student.attemptUnlockAt && student.attemptUnlockAt > now
  );

  const awaitingMentorReview =
    student.sprintCompletionStatus === 'passed_mockmate_pending_mentor';

  const sprintCompleted = student.sprintCompletionStatus === 'completed';

  let canStartNewCycle = false;
  let isEligibleToTakeReview = false;
  let eligibilityReason = '';

  if (activeAssessment) {
    isEligibleToTakeReview = false;
    eligibilityReason =
      'You have an active assessment session. Resume it from your last saved state.';
  } else if (awaitingMentorReview) {
    isEligibleToTakeReview = false;
    eligibilityReason =
      'You have passed MockMate for this sprint. No additional MockMate attempt is needed while awaiting your Bridgeon mentor review.';
  } else if (sprintCompleted) {
    isEligibleToTakeReview = false;
    eligibilityReason = 'This sprint is already completed and approved by your mentor.';
  } else if (isCooldownActive && student.attemptUnlockAt) {
    isEligibleToTakeReview = false;
    eligibilityReason =
      'Your first attempt did not pass. Revision materials are unlocked during the 24-hour waiting period before your second attempt becomes available.';
  } else if (attemptsRemaining <= 0) {
    isEligibleToTakeReview = false;
    canStartNewCycle = true;
    eligibilityReason =
      'Both attempts in this cycle have been used. Review your recommendations and start a new 2-attempt cycle when ready.';
  } else {
    isEligibleToTakeReview = true;
    eligibilityReason = `Eligible for Attempt ${student.attemptsUsedInCycle + 1} of ${maxAttempts} in Cycle ${student.currentCycleNumber}.`;
  }

  let displaySprintStatus = 'In Progress';
  if (awaitingMentorReview) {
    displaySprintStatus = 'Passed MockMate — Mentor Review Pending';
  } else if (sprintCompleted) {
    displaySprintStatus = 'Completed — Mentor Review Passed';
  } else if (student.mentorReviewStatus === 'failed') {
    displaySprintStatus = 'Mentor Review Failed — Fresh Attempts Granted';
  }

  const revisionAccessUnlocked =
    isCooldownActive ||
    student.attemptsUsedInCycle >= 1 && !awaitingMentorReview && !sprintCompleted;

  return {
    student: {
      id: String(student._id),
      name: student.name,
      bridgeonId: student.bridgeonId,
      grade: student.grade,
      sprintCompletionStatus: student.sprintCompletionStatus,
      displaySprintStatus,
      currentCycleNumber: student.currentCycleNumber,
      attemptsUsed: student.attemptsUsedInCycle,
      attemptsRemaining,
      attemptUnlockAt: student.attemptUnlockAt ? student.attemptUnlockAt.toISOString() : null,
      mentorReviewStatus: student.mentorReviewStatus,
      mentorReviewUpdatedAt: student.mentorReviewUpdatedAt
        ? student.mentorReviewUpdatedAt.toISOString()
        : null,
    },
    currentSprint: {
      id: String(sprint._id),
      code: sprint.code,
      order: sprint.order,
      title: sprint.title,
      description: sprint.description,
      targetDurationMinutes: sprint.targetDurationMinutes,
      supportedLanguages: sprint.supportedLanguages,
      topics: topics.map((t) => ({
        id: String(t._id),
        order: t.order,
        code: t.code,
        title: t.title,
        learningObjectives: t.learningObjectives,
        keyConcepts: t.keyConcepts,
        practicalExpectations: t.practicalExpectations,
        revisionResources: revisionAccessUnlocked ? t.revisionResources : [],
      })),
    },
    assessmentAccess: {
      isEligibleToTakeReview,
      canStartNewCycle,
      eligibilityReason,
      revisionAccessUnlocked,
      latestRevisionRecommendations:
        revisionAccessUnlocked && latestCurrentSprintReport
          ? latestCurrentSprintReport.revisionRecommendations
          : [],
      activeAssessment: activeAssessment
        ? {
            id: String(activeAssessment._id),
            stage: activeAssessment.stage,
            status: activeAssessment.status,
            cycleNumber: activeAssessment.cycleNumber,
            attemptNumber: activeAssessment.attemptNumber,
            startedAt: activeAssessment.startedAt.toISOString(),
            lastSavedAt: activeAssessment.lastSavedAt.toISOString(),
          }
        : null,
    },
    latestMockMateResult: latestReport
      ? {
          reportId: String(latestReport._id),
          preliminaryResult: latestReport.preliminaryResult,
          preliminaryDisclosure: latestReport.preliminaryDisclosure,
          cycleNumber: latestReport.cycleNumber,
          attemptNumber: latestReport.attemptNumber,
          createdAt: latestReport.createdAt.toISOString(),
        }
      : null,
    previousAttempts: assessments.map((a) => {
      const populatedSprint = a.sprintId as unknown as {
        _id?: mongoose.Types.ObjectId;
        title?: string;
        code?: string;
      };
      const linkedReport = reportByAssessmentId.get(String(a._id));
      return {
        id: String(a._id),
        sprintTitle: populatedSprint?.title ?? sprint.title,
        cycleNumber: a.cycleNumber,
        attemptNumber: a.attemptNumber,
        stage: a.stage,
        status: a.status,
        startedAt: a.startedAt.toISOString(),
        lastSavedAt: a.lastSavedAt.toISOString(),
        completedAt: a.completedAt ? a.completedAt.toISOString() : null,
        reportId: linkedReport ? String(linkedReport._id) : null,
        preliminaryResult: linkedReport ? linkedReport.preliminaryResult : null,
      };
    }),
    previousReports: reports.map((r) => ({
      id: String(r._id),
      assessmentId: String(r.assessmentId),
      sprintTitle: r.sprintTitleSnapshot,
      cycleNumber: r.cycleNumber,
      attemptNumber: r.attemptNumber,
      preliminaryResult: r.preliminaryResult,
      overallSummary: r.overallSummary,
      hasPdf: Boolean(r.pdfR2Key),
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function startNewAssessmentCycle(studentInput: IStudent) {
  const student = await reconcileManualMentorUpdate(studentInput);

  const activeAssessment = await Assessment.findOne({
    studentId: student._id,
    status: { $in: ['in_progress', 'failed_outage_paused'] },
  });
  if (activeAssessment) {
    throw new HttpError(
      409,
      'You already have an active assessment in progress. Complete or resume it first.',
      'ACTIVE_ASSESSMENT_EXISTS'
    );
  }

  if (
    student.sprintCompletionStatus === 'passed_mockmate_pending_mentor' ||
    student.sprintCompletionStatus === 'completed'
  ) {
    throw new HttpError(
      400,
      'Cannot start a new cycle when MockMate is already passed for this sprint.',
      'CYCLE_NOT_ELIGIBLE'
    );
  }

  const maxAttempts = student.maxAttemptsPerCycle ?? MAX_ATTEMPTS_PER_CYCLE;
  if (student.attemptsUsedInCycle < maxAttempts) {
    throw new HttpError(
      400,
      'You still have attempts remaining in your current cycle.',
      'ATTEMPTS_STILL_REMAINING'
    );
  }

  student.currentCycleNumber += 1;
  student.attemptsUsedInCycle = 0;
  student.attemptUnlockAt = null;
  await student.save();

  return {
    currentCycleNumber: student.currentCycleNumber,
    attemptsUsed: student.attemptsUsedInCycle,
    attemptsRemaining: maxAttempts,
  };
}

export async function listAvailableSprintsForStudent() {
  const sprints = await Sprint.find()
    .select('_id code title description order targetDurationMinutes supportedLanguages')
    .sort({ order: 1 })
    .lean();

  return sprints.map((s) => ({
    id: String(s._id),
    code: s.code,
    title: s.title,
    description: s.description,
    order: s.order,
    targetDurationMinutes: s.targetDurationMinutes,
    supportedLanguages: s.supportedLanguages,
  }));
}

export async function selectSprintForStudent(student: IStudent, sprintId: string) {
  if (!mongoose.Types.ObjectId.isValid(sprintId)) {
    throw new HttpError(400, 'Invalid sprint ID.', 'INVALID_SPRINT_ID');
  }

  const sprint = await Sprint.findById(sprintId).lean();
  if (!sprint) {
    throw new HttpError(404, 'Sprint not found.', 'SPRINT_NOT_FOUND');
  }

  student.currentSprintId = sprint._id;
  student.sprintCompletionStatus = 'in_progress';
  student.currentCycleNumber = 1;
  student.attemptsUsedInCycle = 0;
  student.attemptUnlockAt = null;
  student.mentorReviewStatus = 'not_started';
  await student.save();

  return getStudentDashboardData(student);
}
