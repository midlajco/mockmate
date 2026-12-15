export interface ServiceReadinessItem {
  configured: boolean;
  mode?: string;
  reason?: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  environment: string;
  databaseState: string;
  readiness: {
    database: ServiceReadinessItem;
    session: ServiceReadinessItem;
    gemini: ServiceReadinessItem;
    speechToText: ServiceReadinessItem;
    textToSpeech: ServiceReadinessItem;
    r2Storage: ServiceReadinessItem;
    allAssessmentServicesReady: boolean;
  };
  timestamp: string;
}

export interface AuthUserDto {
  id: string;
  bridgeonId: string;
  role: string;
  isDeveloper?: boolean;
}

export interface AuthStudentDto {
  id: string;
  name: string;
  bridgeonId: string;
  grade: string;
  currentSprintId?: string;
}

export interface AuthSessionResponse {
  user: AuthUserDto;
  student: AuthStudentDto;
  sessionExpiresAt?: string;
}

export interface RevisionResourceDto {
  title: string;
  summary: string;
  focusPoints: string[];
}

export interface SprintTopicDto {
  id: string;
  order: number;
  code: string;
  title: string;
  learningObjectives: string[];
  keyConcepts: string[];
  practicalExpectations: string[];
  revisionResources: RevisionResourceDto[];
}

export interface PreviousAttemptDto {
  id: string;
  sprintTitle: string;
  cycleNumber: number;
  attemptNumber: 1 | 2;
  stage: string;
  status: string;
  startedAt: string;
  lastSavedAt: string;
  completedAt: string | null;
  reportId: string | null;
  preliminaryResult: 'PASS' | 'FAIL' | null;
}

export interface ReportSummaryDto {
  id: string;
  assessmentId: string;
  sprintTitle: string;
  cycleNumber: number;
  attemptNumber: 1 | 2;
  preliminaryResult: 'PASS' | 'FAIL';
  preliminaryDisclosure?: string;
  overallSummary: string;
  hasPdf: boolean;
  createdAt: string;
}

export interface DashboardResponse {
  student: {
    id: string;
    name: string;
    bridgeonId: string;
    grade: string;
    sprintCompletionStatus: 'in_progress' | 'passed_mockmate_pending_mentor' | 'completed';
    displaySprintStatus: string;
    currentCycleNumber: number;
    attemptsUsed: number;
    attemptsRemaining: number;
    attemptUnlockAt: string | null;
    mentorReviewStatus: 'not_started' | 'pending' | 'passed' | 'failed';
    mentorReviewUpdatedAt: string | null;
  };
  currentSprint: {
    id: string;
    code: string;
    order: number;
    title: string;
    description: string;
    targetDurationMinutes: number;
    supportedLanguages: string[];
    topics: SprintTopicDto[];
  };
  assessmentAccess: {
    isEligibleToTakeReview: boolean;
    canStartNewCycle: boolean;
    eligibilityReason: string;
    revisionAccessUnlocked: boolean;
    latestRevisionRecommendations: string[];
    activeAssessment: {
      id: string;
      stage: string;
      status: string;
      cycleNumber: number;
      attemptNumber: 1 | 2;
      startedAt: string;
      lastSavedAt: string;
    } | null;
  };
  latestMockMateResult: {
    reportId: string;
    preliminaryResult: 'PASS' | 'FAIL';
    preliminaryDisclosure: string;
    cycleNumber: number;
    attemptNumber: 1 | 2;
    createdAt: string;
  } | null;
  previousAttempts: PreviousAttemptDto[];
  previousReports: ReportSummaryDto[];
}

export interface ReportDetailResponse {
  report: {
    id: string;
    assessmentId: string;
    bridgeonId: string;
    studentName: string;
    grade: string;
    sprintTitle: string;
    cycleNumber: number;
    attemptNumber: 1 | 2;
    preliminaryResult: 'PASS' | 'FAIL';
    preliminaryDisclosure: string;
    theoryResults: {
      summary: string;
      totalQuestions: number;
      strengths: string[];
      gaps: string[];
    };
    practicalResults: {
      summary: string;
      tasksEvaluated: number;
      zipSubmitted: boolean;
      implementationFeedback: string[];
    };
    topicRatings: {
      topicId: string;
      topicTitle: string;
      rating: 1 | 2 | 3 | 4 | 5 | null;
      status: 'Direct' | 'Indirect' | 'Insufficient Evidence';
      supportingEvidence: string[];
    }[];
    weightingAndThreshold: {
      theoryWeightPercent: number;
      practicalWeightPercent: number;
      passThresholdExplanation: string;
    };
    overallSummary: string;
    evaluationReasoning: string;
    strengths: string[];
    weaknesses: string[];
    revisionRecommendations: string[];
    assumptionsAndLimitations: string[];
    hasPdf: boolean;
    createdAt: string;
  };
  transcripts: {
    id: string;
    stage: 'theory' | 'practical';
    sequenceNumber: number;
    isFollowUp: boolean;
    questionText: string;
    transcriptText: string;
    inputMode: 'voice' | 'text_fallback_after_stt_failure';
    savedAt: string;
  }[];
}

export type AnswerInputMode = 'voice' | 'text_fallback_after_stt_failure';

export interface AssessmentStateResponse {
  voiceProvider: 'web_speech' | 'gcp';
  storageProvider: 'local' | 'r2';
  assessment: {
    id: string;
    sprintId: string;
    cycleNumber: number;
    attemptNumber: 1 | 2;
    stage:
      | 'instructions'
      | 'theory'
      | 'practical'
      | 'evaluating'
      | 'completed'
      | 'aborted_technical';
    status: 'in_progress' | 'completed' | 'failed_outage_paused';
    startedAt: string;
    lastSavedAt: string;
    completedAt: string | null;
    currentDifficulty: 'foundational' | 'intermediate' | 'advanced';
    topicProgress: {
      topicId: string;
      topicCode: string;
      topicTitle: string;
      coverageMode: 'unassessed' | 'direct' | 'indirect';
      interimNotes: string;
      questionsAsked: number;
    }[];
    currentPendingQuestion: {
      stage: 'theory' | 'practical';
      questionText: string;
      topicIds: string[];
      isFollowUp: boolean;
      parentAnswerId: string | null;
      generatedAt: string;
    } | null;
    geminiOutagePauseInfo: {
      pausedAt: string;
      step: string;
      message: string;
    } | null;
  };
  sprint: {
    id: string;
    code: string;
    title: string;
    targetDurationMinutes: number;
    supportedLanguages: string[];
    topics: {
      id: string;
      order: number;
      code: string;
      title: string;
    }[];
  };
  answers: {
    id: string;
    stage: 'theory' | 'practical';
    sequenceNumber: number;
    topicIds: string[];
    isFollowUp: boolean;
    questionText: string;
    inputMode: AnswerInputMode;
    voiceRetryCount: 0 | 1;
    transcriptText: string;
    aiMicroEvaluation: {
      understandingSignal: string;
      followUpNeeded: boolean;
      reasoningNotes: string;
    } | null;
    savedAt: string;
  }[];
  practicalTasks: {
    id: string;
    taskType: string;
    title: string;
    prompt: string;
    requirements: string[];
    requiresZipUpload: boolean;
    staticEvaluationCriteria: string[];
    status: string;
  }[];
  submissions: {
    id: string;
    originalFilename: string;
    sizeBytes: number;
    zipLifecycleStatus: string;
    projectTreeSummary: string[];
    analyzedFiles: { path: string; sizeBytes: number; truncated: boolean }[];
    skippedFiles: { path: string; reason: string }[];
    staticAnalysisFindings: {
      confirmed: string[];
      inferredOrUncertain: string[];
      requirementCoverage: string[];
      codeQualityNotes: string[];
    } | null;
  }[];
}

export interface DeveloperTopicUploadInput {
  order?: number;
  code?: string;
  title: string;
  learningObjectives?: string[];
  keyConcepts?: string[];
  practicalExpectations?: string[];
  revisionResources?: RevisionResourceDto[];
}

export interface DeveloperSprintDto {
  id: string;
  code: string;
  order: number;
  title: string;
  description: string;
  targetDurationMinutes: number;
  supportedLanguages: string[];
  isActive: boolean;
  version: number;
  topicsCount: number;
  topics: SprintTopicDto[];
}

export interface DeveloperSprintsResponse {
  currentSprintId: string;
  studentStatus: {
    sprintCompletionStatus: string;
    currentCycleNumber: number;
    attemptsUsedInCycle: number;
    mentorReviewStatus: string;
    activeAssessmentId: string | null;
    activeAssessmentStage: string | null;
  };
  sprints: DeveloperSprintDto[];
}

export interface CreateSprintPayload {
  code: string;
  order?: number;
  title: string;
  description: string;
  targetDurationMinutes?: number;
  supportedLanguages?: string[];
  isActive?: boolean;
}

export interface ImportSprintJsonPayload {
  sprint: CreateSprintPayload & {
    version?: number;
    topics: DeveloperTopicUploadInput[];
  };
  mode: 'upsert' | 'replace';
  selectAfterImport: boolean;
  resetProgress: boolean;
}
