import type {
  AnswerInputMode,
  AssessmentStateResponse,
  AuthSessionResponse,
  DashboardResponse,
  HealthResponse,
  ReportDetailResponse,
  ReportSummaryDto,
} from '../types/api';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let code: string | undefined;
    try {
      const errBody = (await response.json()) as { error?: string; code?: string };
      if (errBody.error) message = errBody.error;
      if (errBody.code) code = errBody.code;
    } catch {
      // Ignore parse error
    }
    throw new ApiError(response.status, message, code);
  }

  return response.json() as Promise<T>;
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/api/v1/health');
}

export function login(bridgeonId: string, password: string): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ bridgeonId, password }),
  });
}

export function logout(): Promise<{ message: string }> {
  return apiRequest<{ message: string }>('/api/v1/auth/logout', {
    method: 'POST',
  });
}

export function fetchCurrentSession(): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/api/v1/auth/me');
}

export function fetchDashboard(): Promise<DashboardResponse> {
  return apiRequest<DashboardResponse>('/api/v1/student/dashboard');
}

export function startNewCycle(): Promise<{
  currentCycleNumber: number;
  attemptsUsed: number;
  attemptsRemaining: number;
}> {
  return apiRequest('/api/v1/student/cycles/start-new', {
    method: 'POST',
  });
}

export function fetchReports(): Promise<{ reports: ReportSummaryDto[] }> {
  return apiRequest<{ reports: ReportSummaryDto[] }>('/api/v1/reports');
}

export function fetchReportDetail(reportId: string): Promise<ReportDetailResponse> {
  return apiRequest<ReportDetailResponse>(`/api/v1/reports/${encodeURIComponent(reportId)}`);
}

export function fetchActiveAssessment(): Promise<{ active: AssessmentStateResponse | null }> {
  return apiRequest<{ active: AssessmentStateResponse | null }>('/api/v1/assessments/active');
}

export function startAssessment(): Promise<AssessmentStateResponse> {
  return apiRequest<AssessmentStateResponse>('/api/v1/assessments/start', {
    method: 'POST',
  });
}

export function submitTheoryAnswer(
  assessmentId: string,
  payload: {
    transcriptText: string;
    inputMode: AnswerInputMode;
    voiceRetryCount: 0 | 1;
    sttFailureReason?: string;
  }
): Promise<AssessmentStateResponse> {
  return apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/theory/answer`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function resumeAssessment(assessmentId: string): Promise<AssessmentStateResponse> {
  return apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/resume`,
    {
      method: 'POST',
    }
  );
}

export function startPracticalStage(assessmentId: string): Promise<AssessmentStateResponse> {
  return apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/practical/start`,
    {
      method: 'POST',
    }
  );
}

export function submitPracticalAnswer(
  assessmentId: string,
  payload: {
    transcriptText: string;
    inputMode: AnswerInputMode;
    voiceRetryCount: 0 | 1;
    sttFailureReason?: string;
  }
): Promise<AssessmentStateResponse> {
  return apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/practical/answer`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function uploadPracticalZip(
  assessmentId: string,
  file: File
): Promise<AssessmentStateResponse> {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(
    `${API_BASE}/api/v1/assessments/${encodeURIComponent(assessmentId)}/practical/upload-zip`,
    {
      method: 'POST',
      credentials: 'include',
      body: formData,
    }
  );

  if (!response.ok) {
    let message = `ZIP upload failed (${response.status})`;
    let code: string | undefined;
    try {
      const errBody = (await response.json()) as { error?: string; code?: string };
      if (errBody.error) message = errBody.error;
      if (errBody.code) code = errBody.code;
    } catch {
      // Ignore parse error
    }
    throw new ApiError(response.status, message, code);
  }

  return response.json() as Promise<AssessmentStateResponse>;
}

export function finalizeAssessment(assessmentId: string): Promise<{
  reportId: string;
  preliminaryResult: 'PASS' | 'FAIL';
  state: AssessmentStateResponse;
}> {
  return apiRequest(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/finalize`,
    {
      method: 'POST',
    }
  );
}

export function endAssessmentEarly(assessmentId: string): Promise<{
  reportId: string;
  preliminaryResult: 'PASS' | 'FAIL';
  state: AssessmentStateResponse;
}> {
  return apiRequest(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/end-early`,
    {
      method: 'POST',
    }
  );
}

export function getReportPdfDownloadUrl(reportId: string): string {
  return `${API_BASE}/api/v1/reports/${encodeURIComponent(reportId)}/pdf`;
}

export function requestLiveToken(assessmentId: string): Promise<{
  token: string;
  model: string;
  voiceName: string;
}> {
  return apiRequest(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/live-token`,
    {
      method: 'POST',
    }
  );
}

export function saveLiveTurn(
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
): Promise<AssessmentStateResponse> {
  return apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/live-turn`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}
