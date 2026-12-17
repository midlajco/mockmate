import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  Clock,
  Code2,
  FileEdit,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ApiError,
  fetchAvailableSprints,
  fetchDashboard,
  getCachedDashboard,
  selectStudentSprint,
  startNewCycle,
  type AvailableSprint,
} from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { DashboardResponse } from '../types/api';

function formatShortDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString();
}

export function DashboardPage() {
  const { user, clearLocalSession } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardResponse | null>(() => getCachedDashboard());
  const [loading, setLoading] = useState(() => getCachedDashboard() === null);
  const [error, setError] = useState<string | null>(null);
  const [cycleLoading, setCycleLoading] = useState(false);
  const [sprints, setSprints] = useState<AvailableSprint[]>([]);
  const [switchingSprint, setSwitchingSprint] = useState(false);

  const loadDashboard = useCallback(async (force = false) => {
    if (!getCachedDashboard()) {
      setLoading(true);
    }
    setError(null);
    try {
      const [res, sprintList] = await Promise.all([
        fetchDashboard(force),
        fetchAvailableSprints().catch(() => []),
      ]);
      setData(res);
      setSprints(sprintList);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearLocalSession();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [clearLocalSession]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  async function handleSelectSprint(sprintId: string) {
    if (!sprintId || sprintId === data?.currentSprint.id) return;
    setSwitchingSprint(true);
    setError(null);
    try {
      const updated = await selectStudentSprint(sprintId);
      setData(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch sprint.');
    } finally {
      setSwitchingSprint(false);
    }
  }

  async function handleStartNewCycle() {
    setCycleLoading(true);
    setError(null);
    try {
      await startNewCycle();
      await loadDashboard(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start a new assessment cycle.');
    } finally {
      setCycleLoading(false);
    }
  }

  if (loading) {
    return (
      <main className="page-wrap">
        <div className="card">Loading your Bridgeon assessment dashboard...</div>
      </main>
    );
  }

  if (error && !data) {
    return (
      <main className="page-wrap">
        <div className="alert alert-err">
          <ShieldAlert size={18} />
          <span>{error}</span>
        </div>
      </main>
    );
  }

  if (!data) return null;

  const { student, currentSprint, assessmentAccess, latestMockMateResult } = data;
  const isCooldownActive = Boolean(
    student.attemptUnlockAt && new Date(student.attemptUnlockAt) > new Date()
  );

  let sprintProgressPercent = 0;
  if (
    student.sprintCompletionStatus === 'completed' ||
    student.sprintCompletionStatus === 'passed_mockmate_pending_mentor'
  ) {
    sprintProgressPercent = 100;
  } else if (assessmentAccess.activeAssessment) {
    const st = assessmentAccess.activeAssessment.stage;
    sprintProgressPercent =
      st === 'evaluating' ? 90 : st === 'practical' ? 66 : st === 'theory' ? 35 : 15;
  } else if (student.attemptsUsed > 0) {
    sprintProgressPercent = Math.min(66, student.attemptsUsed * 33);
  }

  let shortStatusLabel = 'Ready';
  if (assessmentAccess.activeAssessment) {
    shortStatusLabel = 'In Progress';
  } else if (student.sprintCompletionStatus === 'passed_mockmate_pending_mentor') {
    shortStatusLabel = 'Mentor Pending';
  } else if (student.sprintCompletionStatus === 'completed') {
    shortStatusLabel = 'Completed';
  } else if (isCooldownActive) {
    shortStatusLabel = 'Cooldown';
  } else if (assessmentAccess.canStartNewCycle) {
    shortStatusLabel = 'Cycle Used';
  }

  const sprintLabel = `Sprint ${String(currentSprint.order).padStart(2, '0')}: ${currentSprint.title}`;

  return (
    <main className="page-wrap">
      <section
        className="card"
        style={{
          marginBottom: 16,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          padding: '12px 16px',
        }}
      >
        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
          Select Sprint
        </div>
        <select
          className="input"
          value={currentSprint.id}
          disabled={switchingSprint || sprints.length === 0}
          onChange={(e) => void handleSelectSprint(e.target.value)}
          style={{ maxWidth: 360 }}
        >
          {sprints.length === 0 ? (
            <option value={currentSprint.id}>{sprintLabel}</option>
          ) : (
            sprints.map((s) => (
              <option key={s.id} value={s.id}>
                Sprint {String(s.order).padStart(2, '0')}: {s.title}
              </option>
            ))
          )}
        </select>
      </section>
      {/* Top Greeting Header */}
      <header className="page-header-bar">
        <div>
          <h1 style={{ margin: '0 0 4px', fontSize: '1.65rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Hello, {student.name}
          </h1>
          <p className="muted" style={{ margin: 0 }}>
            Ready for your next sprint assessment?
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link to="/system" className="icon-btn" title="System Readiness & Status" aria-label="System Readiness">
            <Bell size={17} />
          </Link>
          <Link to="/history" className="icon-btn" title={`${student.name} (${student.bridgeonId})`} aria-label="Attempts & History">
            <User size={17} />
          </Link>
        </div>
      </header>

      {error && (
        <div className="alert alert-err">
          <ShieldAlert size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Main 2-Column Hero Grid */}
      <section className="dashboard-grid">
        {/* Left: Current Sprint Card */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
                marginBottom: 6,
              }}
            >
              <div className="eyebrow">Current Sprint</div>
              {user?.isDeveloper && (
                <Link
                  to="/developer"
                  className="btn btn-secondary btn-sm"
                  style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                >
                  <Code2 size={13} />
                  Switch Sprint / Upload Topics
                </Link>
              )}
            </div>
            <h2 style={{ margin: '0 0 6px', fontSize: '1.25rem', fontWeight: 700, letterSpacing: '-0.01em' }}>
              {sprintLabel}
            </h2>
            <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
              {currentSprint.description}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${sprintProgressPercent}%` }} />
            </div>
            <span style={{ fontSize: '0.84rem', fontWeight: 700, minWidth: 36, textAlign: 'right' }}>
              {sprintProgressPercent}%
            </span>
          </div>

          <div className="sprint-stats-row">
            <div className="sprint-stat-item">
              <div className="sprint-stat-icon">
                <RefreshCw size={15} />
              </div>
              <div>
                <div className="eyebrow" style={{ fontSize: '0.74rem' }}>
                  Cycle
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>
                  C{student.currentCycleNumber}
                </div>
              </div>
            </div>

            <div className="sprint-stat-item">
              <div className="sprint-stat-icon">
                <FileEdit size={15} />
              </div>
              <div>
                <div className="eyebrow" style={{ fontSize: '0.74rem' }}>
                  Attempts
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>
                  {student.attemptsUsed} / 2
                </div>
              </div>
            </div>

            <div className="sprint-stat-item">
              <div className="sprint-stat-icon">
                <ShieldCheck size={15} />
              </div>
              <div>
                <div className="eyebrow" style={{ fontSize: '0.74rem' }}>
                  Status
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{shortStatusLabel}</div>
              </div>
            </div>
          </div>

          {/* Primary Action Button */}
          {assessmentAccess.activeAssessment ? (
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', padding: '13px 18px', fontSize: '0.94rem' }}
              onClick={() => navigate('/assessment/session')}
            >
              Resume Assessment
              <ArrowRight size={16} />
            </button>
          ) : assessmentAccess.isEligibleToTakeReview ? (
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', padding: '13px 18px', fontSize: '0.94rem' }}
              onClick={() => navigate('/assessment/instructions')}
            >
              Start Assessment
              <ArrowRight size={16} />
            </button>
          ) : assessmentAccess.canStartNewCycle ? (
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', padding: '13px 18px', fontSize: '0.94rem' }}
              onClick={handleStartNewCycle}
              disabled={cycleLoading}
            >
              {cycleLoading ? 'Starting New Cycle...' : 'Start New 2-Attempt Cycle'}
              <ArrowRight size={16} />
            </button>
          ) : (
            <div
              className={`alert ${
                student.sprintCompletionStatus === 'passed_mockmate_pending_mentor'
                  ? 'alert-ok'
                  : 'alert-info'
              }`}
            >
              <span>{assessmentAccess.eligibilityReason}</span>
            </div>
          )}
        </div>

        {/* Right Column: Latest Result + Next Attempt */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-sm" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>
              Latest Result <span className="muted" style={{ fontWeight: 400 }}>(Preliminary)</span>
            </div>

            {latestMockMateResult ? (
              <>
                <span
                  style={{
                    display: 'inline-block',
                    width: 'fit-content',
                    padding: '5px 14px',
                    borderRadius: 8,
                    fontWeight: 700,
                    fontSize: '0.92rem',
                    letterSpacing: '0.02em',
                    background:
                      latestMockMateResult.preliminaryResult === 'PASS'
                        ? '#dcfce7'
                        : '#fee2e2',
                    color:
                      latestMockMateResult.preliminaryResult === 'PASS'
                        ? '#15803d'
                        : '#b91c1c',
                  }}
                >
                  {latestMockMateResult.preliminaryResult}
                </span>

                <div className="muted" style={{ fontSize: '0.82rem' }}>
                  Attempt {latestMockMateResult.attemptNumber} •{' '}
                  {formatShortDate(latestMockMateResult.createdAt)}
                </div>

                <Link
                  to={`/reports/${latestMockMateResult.reportId}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontWeight: 600,
                    fontSize: '0.86rem',
                    color: 'var(--text-primary)',
                  }}
                >
                  View Report <ArrowRight size={14} />
                </Link>
              </>
            ) : (
              <div className="muted" style={{ fontSize: '0.85rem' }}>
                No completed MockMate reports yet.
              </div>
            )}
          </div>

          <div className="card card-sm" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>Next Attempt</div>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <Clock size={18} color="#4b5563" style={{ marginTop: 2, flexShrink: 0 }} />
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>
                  {assessmentAccess.activeAssessment
                    ? 'Session in progress'
                    : student.sprintCompletionStatus === 'passed_mockmate_pending_mentor'
                      ? 'Mentor review pending'
                      : student.sprintCompletionStatus === 'completed'
                        ? 'Sprint completed'
                        : isCooldownActive
                          ? '24-hour revision window'
                          : assessmentAccess.canStartNewCycle
                            ? 'Start a new cycle'
                            : 'Available now'}
                </div>
                <div className="muted" style={{ fontSize: '0.82rem', marginTop: 2 }}>
                  {isCooldownActive
                    ? `Unlocks at ${formatDateTime(student.attemptUnlockAt)}`
                    : assessmentAccess.eligibilityReason}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Revision Recommendations (only when unlocked) */}
      {assessmentAccess.revisionAccessUnlocked &&
        assessmentAccess.latestRevisionRecommendations.length > 0 && (
          <section className="alert alert-warn">
            <Award size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Personalised Revision Suggestions (Unlocked):</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {assessmentAccess.latestRevisionRecommendations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </section>
        )}

      {/* Sprint Syllabus Topics */}
      <section className="card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 14,
          }}
        >
          <h2 className="section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <BookOpen size={18} color="#65a30d" />
            Sprint Topics ({currentSprint.topics.length})
          </h2>
          <span className="muted" style={{ fontSize: '0.82rem' }}>
            {student.grade} · Target ~{currentSprint.targetDurationMinutes} mins
          </span>
        </div>

        <div className="grid-2">
          {currentSprint.topics.map((topic) => (
            <div
              key={topic.id}
              style={{
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                padding: '14px 16px',
                background: 'var(--bg-muted)',
              }}
            >
              <div style={{ fontWeight: 600, fontSize: '0.92rem', marginBottom: 6 }}>
                {topic.order}. {topic.title}
              </div>
              <ul
                style={{
                  margin: 0,
                  paddingLeft: 18,
                  color: 'var(--text-secondary)',
                  fontSize: '0.82rem',
                  lineHeight: 1.5,
                }}
              >
                {topic.keyConcepts.slice(0, 3).map((concept) => (
                  <li key={concept}>{concept}</li>
                ))}
              </ul>

              {assessmentAccess.revisionAccessUnlocked && topic.revisionResources.length > 0 && (
                <div
                  style={{
                    marginTop: 10,
                    paddingTop: 10,
                    borderTop: '1px dashed var(--border)',
                    fontSize: '0.8rem',
                    color: 'var(--lime-text)',
                  }}
                >
                  <strong>Revision Focus:</strong> {topic.revisionResources[0].summary}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
