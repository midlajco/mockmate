import type {
  AnswerInputMode,
  AssessmentStateResponse,
  AuthSessionResponse,
  CreateSprintPayload,
  DashboardResponse,
  DeveloperSprintDto,
  DeveloperSprintsResponse,
  DeveloperTopicUploadInput,
  HealthResponse,
  ImportSprintJsonPayload,
  ReportDetailResponse,
  ReportSummaryDto,
} from '../types/api';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';
const DEFAULT_CACHE_TTL_MS = 30_000;

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

const responseCache = new Map<string, CacheEntry<unknown>>();
const inFlightGets = new Map<string, Promise<unknown>>();

function getCachedValue<T>(key: string, maxAgeMs = Infinity): T | null {
  const entry = responseCache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > maxAgeMs) return null;
  return entry.data;
}

function setCachedValue<T>(key: string, data: T): T {
  responseCache.set(key, { data, fetchedAt: Date.now() });
  return data;
}

export function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
}

async function dedupedGet<T>(
  cacheKey: string,
  path: string,
  options?: { force?: boolean; ttlMs?: number }
): Promise<T> {
  const ttlMs = options?.ttlMs ?? 0;
  if (!options?.force && ttlMs > 0) {
    const fresh = getCachedValue<T>(cacheKey, ttlMs);
    if (fresh !== null) return fresh;
  }

  const existing = inFlightGets.get(cacheKey) as Promise<T> | undefined;
  if (existing) return existing;

  const req = apiRequest<T>(path)
    .then((data) => setCachedValue(cacheKey, data))
    .finally(() => {
      inFlightGets.delete(cacheKey);
    });

  inFlightGets.set(cacheKey, req);
  return req;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(
  path: string,
  init?: RequestInit,
  retryOnDbUnavailable = true
): Promise<T> {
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

    if (retryOnDbUnavailable && response.status === 503 && code === 'DATABASE_UNAVAILABLE') {
      await new Promise((resolve) => setTimeout(resolve, 450));
      return apiRequest<T>(path, init, false);
    }

    throw new ApiError(response.status, message, code);
  }

  return response.json() as Promise<T>;
}

export function getCachedHealth(): HealthResponse | null {
  return getCachedValue<HealthResponse>('health', DEFAULT_CACHE_TTL_MS * 2);
}

export function fetchHealth(force = false): Promise<HealthResponse> {
  return dedupedGet<HealthResponse>('health', '/api/v1/health', {
    force,
    ttlMs: force ? 0 : 10_000,
  });
}

export async function login(bridgeonId: string, password: string): Promise<AuthSessionResponse> {
  invalidateApiCache();
  return apiRequest<AuthSessionResponse>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ bridgeonId, password }),
  });
}

export async function logout(): Promise<{ message: string }> {
  invalidateApiCache();
  return apiRequest<{ message: string }>('/api/v1/auth/logout', {
    method: 'POST',
  });
}

export function fetchCurrentSession(): Promise<AuthSessionResponse> {
  return dedupedGet<AuthSessionResponse>('auth:me', '/api/v1/auth/me', {
    force: true,
  });
}

export function getCachedDashboard(): DashboardResponse | null {
  return getCachedValue<DashboardResponse>('dashboard');
}

export function fetchDashboard(force = false): Promise<DashboardResponse> {
  return dedupedGet<DashboardResponse>('dashboard', '/api/v1/student/dashboard', {
    force,
    ttlMs: force ? 0 : 5_000,
  });
}

export async function startNewCycle(): Promise<{
  currentCycleNumber: number;
  attemptsUsed: number;
  attemptsRemaining: number;
}> {
  const res = await apiRequest<{
    currentCycleNumber: number;
    attemptsUsed: number;
    attemptsRemaining: number;
  }>('/api/v1/student/cycles/start-new', {
    method: 'POST',
  });
  invalidateApiCache('dashboard');
  return res;
}

export function getCachedReports(): ReportSummaryDto[] | null {
  const res = getCachedValue<{ reports: ReportSummaryDto[] }>('reports');
  return res ? res.reports : null;
}

export function fetchReports(force = false): Promise<{ reports: ReportSummaryDto[] }> {
  return dedupedGet<{ reports: ReportSummaryDto[] }>('reports', '/api/v1/reports', {
    force,
    ttlMs: force ? 0 : 5_000,
  });
}

export function getCachedReportDetail(reportId: string): ReportDetailResponse | null {
  return getCachedValue<ReportDetailResponse>(`report:${reportId}`);
}

export function fetchReportDetail(reportId: string, force = false): Promise<ReportDetailResponse> {
  return dedupedGet<ReportDetailResponse>(
    `report:${reportId}`,
    `/api/v1/reports/${encodeURIComponent(reportId)}`,
    {
      force,
      ttlMs: force ? 0 : DEFAULT_CACHE_TTL_MS,
    }
  );
}

export function getCachedActiveAssessment(): AssessmentStateResponse | null {
  const res = getCachedValue<{ active: AssessmentStateResponse | null }>('assessment:active');
  return res ? res.active : null;
}

export function fetchActiveAssessment(
  force = false
): Promise<{ active: AssessmentStateResponse | null }> {
  return dedupedGet<{ active: AssessmentStateResponse | null }>(
    'assessment:active',
    '/api/v1/assessments/active',
    {
      force,
      ttlMs: force ? 0 : 2_000,
    }
  );
}

function cacheActiveAssessmentState(state: AssessmentStateResponse): AssessmentStateResponse {
  setCachedValue('assessment:active', { active: state });
  invalidateApiCache('dashboard');
  return state;
}

export async function startAssessment(): Promise<AssessmentStateResponse> {
  const state = await apiRequest<AssessmentStateResponse>('/api/v1/assessments/start', {
    method: 'POST',
  });
  return cacheActiveAssessmentState(state);
}

export async function submitTheoryAnswer(
  assessmentId: string,
  payload: {
    transcriptText: string;
    inputMode: AnswerInputMode;
    voiceRetryCount: 0 | 1;
    sttFailureReason?: string;
  }
): Promise<AssessmentStateResponse> {
  const state = await apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/theory/answer`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return cacheActiveAssessmentState(state);
}

export async function resumeAssessment(assessmentId: string): Promise<AssessmentStateResponse> {
  const state = await apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/resume`,
    {
      method: 'POST',
    }
  );
  return cacheActiveAssessmentState(state);
}

export async function startPracticalStage(assessmentId: string): Promise<AssessmentStateResponse> {
  const state = await apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/practical/start`,
    {
      method: 'POST',
    }
  );
  return cacheActiveAssessmentState(state);
}

export async function submitPracticalAnswer(
  assessmentId: string,
  payload: {
    transcriptText: string;
    inputMode: AnswerInputMode;
    voiceRetryCount: 0 | 1;
    sttFailureReason?: string;
  }
): Promise<AssessmentStateResponse> {
  const state = await apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/practical/answer`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return cacheActiveAssessmentState(state);
}

export async function skipPracticalStage(
  assessmentId: string
): Promise<AssessmentStateResponse> {
  const state = await apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/practical/skip`,
    {
      method: 'POST',
    }
  );
  return cacheActiveAssessmentState(state);
}

export interface AvailableSprint {
  id: string;
  code: string;
  title: string;
  description: string;
  order: number;
  targetDurationMinutes: number;
  supportedLanguages: string[];
}

export async function fetchAvailableSprints(): Promise<AvailableSprint[]> {
  const res = await apiRequest<{ sprints: AvailableSprint[] }>('/api/v1/student/sprints');
  return res.sprints;
}

export async function selectStudentSprint(sprintId: string): Promise<DashboardResponse> {
  const res = await apiRequest<DashboardResponse>('/api/v1/student/select-sprint', {
    method: 'POST',
    body: JSON.stringify({ sprintId }),
  });
  return res;
}

export async function submitPracticalGitRepo(
  assessmentId: string,
  repoUrl: string
): Promise<AssessmentStateResponse> {
  const state = await apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/practical/git-repo`,
    {
      method: 'POST',
      body: JSON.stringify({ repoUrl }),
    }
  );
  return cacheActiveAssessmentState(state);
}

export async function uploadPracticalZip(
  assessmentId: string,
  file: File,
  retryOnDbUnavailable = true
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
    if (retryOnDbUnavailable && response.status === 503 && code === 'DATABASE_UNAVAILABLE') {
      await new Promise((resolve) => setTimeout(resolve, 450));
      return uploadPracticalZip(assessmentId, file, false);
    }
    throw new ApiError(response.status, message, code);
  }

  const state = (await response.json()) as AssessmentStateResponse;
  return cacheActiveAssessmentState(state);
}

export async function finalizeAssessment(assessmentId: string): Promise<{
  reportId: string;
  preliminaryResult: 'PASS' | 'FAIL';
  state: AssessmentStateResponse;
}> {
  const res = await apiRequest<{
    reportId: string;
    preliminaryResult: 'PASS' | 'FAIL';
    state: AssessmentStateResponse;
  }>(`/api/v1/assessments/${encodeURIComponent(assessmentId)}/finalize`, {
    method: 'POST',
  });
  invalidateApiCache();
  return res;
}

export async function endAssessmentEarly(assessmentId: string): Promise<{
  reportId: string;
  preliminaryResult: 'PASS' | 'FAIL';
  state: AssessmentStateResponse;
}> {
  const res = await apiRequest<{
    reportId: string;
    preliminaryResult: 'PASS' | 'FAIL';
    state: AssessmentStateResponse;
  }>(`/api/v1/assessments/${encodeURIComponent(assessmentId)}/end-early`, {
    method: 'POST',
  });
  invalidateApiCache();
  return res;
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

export async function saveLiveTurn(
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
  const state = await apiRequest<AssessmentStateResponse>(
    `/api/v1/assessments/${encodeURIComponent(assessmentId)}/live-turn`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return cacheActiveAssessmentState(state);
}

export function prefetchRouteData(path: string): void {
  if (path === '/dashboard' || path === '/history' || path === '/assessment/instructions') {
    void fetchDashboard().catch(() => undefined);
  } else if (path === '/reports') {
    void fetchReports().catch(() => undefined);
  } else if (path === '/system') {
    void fetchHealth().catch(() => undefined);
  } else if (path === '/assessment/session') {
    void fetchActiveAssessment().catch(() => undefined);
  } else if (path === '/developer') {
    void fetchDeveloperSprints().catch(() => undefined);
  }
}

export async function unlockDeveloperMode(accessKey: string): Promise<{ isDeveloper: boolean }> {
  const res = await apiRequest<{ isDeveloper: boolean }>('/api/v1/developer/unlock', {
    method: 'POST',
    body: JSON.stringify({ accessKey }),
  });
  invalidateApiCache();
  return res;
}

export async function lockDeveloperMode(): Promise<{ isDeveloper: boolean }> {
  const res = await apiRequest<{ isDeveloper: boolean }>('/api/v1/developer/lock', {
    method: 'POST',
  });
  invalidateApiCache();
  return res;
}

export function getCachedDeveloperSprints(): DeveloperSprintsResponse | null {
  return getCachedValue<DeveloperSprintsResponse>('developer:sprints');
}

export function fetchDeveloperSprints(force = false): Promise<DeveloperSprintsResponse> {
  return dedupedGet<DeveloperSprintsResponse>('developer:sprints', '/api/v1/developer/sprints', {
    force,
    ttlMs: force ? 0 : 10_000,
  });
}

export async function selectDeveloperSprint(
  sprintId: string,
  resetProgress = true
): Promise<{
  currentSprintId: string;
  sprintTitle: string;
  sprintOrder: number;
  topicCount: number;
  resetProgress: boolean;
}> {
  const res = await apiRequest<{
    currentSprintId: string;
    sprintTitle: string;
    sprintOrder: number;
    topicCount: number;
    resetProgress: boolean;
  }>('/api/v1/developer/sprint', {
    method: 'POST',
    body: JSON.stringify({ sprintId, resetProgress }),
  });
  invalidateApiCache();
  return res;
}

export async function createDeveloperSprint(
  payload: CreateSprintPayload
): Promise<{ sprint: Omit<DeveloperSprintDto, 'topicsCount' | 'topics'> }> {
  const res = await apiRequest<{ sprint: Omit<DeveloperSprintDto, 'topicsCount' | 'topics'> }>(
    '/api/v1/developer/sprints',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  invalidateApiCache('developer:');
  return res;
}

export async function uploadDeveloperTopics(
  sprintId: string,
  mode: 'upsert' | 'replace',
  topics: DeveloperTopicUploadInput[]
): Promise<{
  sprintId: string;
  sprintTitle: string;
  mode: string;
  uploadedCount: number;
  totalSprintTopics: number;
}> {
  const res = await apiRequest<{
    sprintId: string;
    sprintTitle: string;
    mode: string;
    uploadedCount: number;
    totalSprintTopics: number;
  }>('/api/v1/developer/topics/upload', {
    method: 'POST',
    body: JSON.stringify({ sprintId, mode, topics }),
  });
  invalidateApiCache();
  return res;
}

export async function importDeveloperSprintJson(payload: ImportSprintJsonPayload): Promise<{
  sprintId: string;
  sprintCode: string;
  sprintTitle: string;
  mode: string;
  uploadedCount: number;
  totalSprintTopics: number;
  selected: boolean;
}> {
  const res = await apiRequest<{
    sprintId: string;
    sprintCode: string;
    sprintTitle: string;
    mode: string;
    uploadedCount: number;
    totalSprintTopics: number;
    selected: boolean;
  }>('/api/v1/developer/sprints/import-json', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  invalidateApiCache();
  return res;
}

export async function deleteDeveloperTopic(topicId: string): Promise<{
  deletedTopicId: string;
  sprintId: string;
  title: string;
}> {
  const res = await apiRequest<{
    deletedTopicId: string;
    sprintId: string;
    title: string;
  }>(`/api/v1/developer/topics/${encodeURIComponent(topicId)}`, {
    method: 'DELETE',
  });
  invalidateApiCache();
  return res;
}
