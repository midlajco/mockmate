import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  ChevronDown,
  Clock,
  Code2,
  ShieldAlert,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, fetchDashboard, getCachedDashboard, startNewCycle } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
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
  const { syncFromDashboard } = useNotifications();
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardResponse | null>(() => getCachedDashboard());
  const [loading, setLoading] = useState(() => getCachedDashboard() === null);
  const [error, setError] = useState<string | null>(null);
  const [cycleLoading, setCycleLoading] = useState(false);
  const [openTopicId, setOpenTopicId] = useState<string | null>(null);

  const loadDashboard = useCallback(async (force = false) => {
    if (!getCachedDashboard()) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetchDashboard(force);
      setData(res);
      syncFromDashboard(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearLocalSession();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [clearLocalSession, syncFromDashboard]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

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
        <div className="card">Loading your Bridgeon Skillversity assessment dashboard...</div>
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
      {/* Top Greeting Header */}
      <header className="page-header-bar anim-fade-up stagger-1">
        <div>
          <div className="editorial-kicker" style={{ marginBottom: 6 }}>
            Student Workspace · {student.bridgeonId}
          </div>
          <h1
            className="editorial-heading"
            style={{ margin: '0 0 6px', fontSize: 'clamp(1.85rem, 3vw, 2.35rem)' }}
          >
            Hello, {student.name}.
          </h1>
          <p className="muted" style={{ margin: 0 }}>
            Ready for your next sprint assessment?
          </p>
        </div>
      </header>

      {error && (
        <div className="alert alert-err">
          <ShieldAlert size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Unified Current Sprint Card with Included Minimal Assessment Log */}
      <section
        className="card card-interactive anim-fade-up stagger-2"
        style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
      >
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="eyebrow">Current Sprint</span>
              <span className="dashboard-compact-meta-sep">·</span>
              <span className="muted" style={{ fontSize: '0.78rem' }}>
                Cycle C{student.currentCycleNumber} · {student.attemptsUsed} / 2 Attempts ·{' '}
                <strong style={{ color: 'var(--text-primary)' }}>{shortStatusLabel}</strong>
              </span>
            </div>

            {user?.isDeveloper && (
              <Link
                to="/developer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  color: 'var(--cobalt)',
                }}
              >
                <Code2 size={12} />
                Switch Sprint
              </Link>
            )}
          </div>

          <h2 className="editorial-heading" style={{ margin: 0, fontSize: '1.48rem' }}>
            {sprintLabel}
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="progress-track" style={{ height: 4 }}>
            <div className="progress-fill" style={{ width: `${sprintProgressPercent}%` }} />
          </div>
          <span
            className="muted"
            style={{ fontSize: '0.78rem', fontWeight: 600, minWidth: 34, textAlign: 'right' }}
          >
            {sprintProgressPercent}%
          </span>
        </div>

        {/* Primary Start / Resume Assessment Button */}
        {assessmentAccess.activeAssessment ? (
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%', padding: '13px 20px', fontSize: '0.92rem' }}
            onClick={() => navigate('/assessment/session')}
          >
            Resume Assessment
            <ArrowRight size={16} />
          </button>
        ) : assessmentAccess.isEligibleToTakeReview ? (
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%', padding: '13px 20px', fontSize: '0.92rem' }}
            onClick={() => navigate('/assessment/instructions')}
          >
            Start Assessment
            <ArrowRight size={16} />
          </button>
        ) : assessmentAccess.canStartNewCycle ? (
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%', padding: '13px 20px', fontSize: '0.92rem' }}
            onClick={handleStartNewCycle}
            disabled={cycleLoading}
          >
            {cycleLoading ? 'Starting New Cycle...' : 'Start New 2-Attempt Cycle'}
            <ArrowRight size={16} />
          </button>
        ) : (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div
              className={`alert ${
                student.sprintCompletionStatus === 'passed_mockmate_pending_mentor'
                  ? 'alert-ok'
                  : 'alert-info'
              }`}
              style={{ flex: '1 1 320px', padding: '10px 14px', fontSize: '0.82rem' }}
            >
              <span>{assessmentAccess.eligibilityReason}</span>
            </div>
            <Link to="/assessment/instructions" className="btn btn-secondary btn-sm">
              Assessment Briefing
              <ArrowRight size={14} />
            </Link>
          </div>
        )}

        {/* Included Minimal Assessment Log & Revision Window */}
        <div
          className="dashboard-compact-footer"
          style={{
            paddingTop: 14,
            borderTop: '1px solid var(--border)',
            gap: 12,
          }}
        >
          <div className="dashboard-compact-meta">
            <span className="eyebrow" style={{ fontSize: '0.68rem', marginRight: 2 }}>
              Latest
            </span>
            {latestMockMateResult ? (
              <>
                <span
                  className={`pill ${latestMockMateResult.preliminaryResult === 'PASS' ? 'ok' : 'err'}`}
                  style={{ padding: '2px 9px', fontSize: '0.7rem', fontWeight: 700 }}
                >
                  {latestMockMateResult.preliminaryResult}
                </span>
                <span>
                  Attempt {latestMockMateResult.attemptNumber} ·{' '}
                  {formatShortDate(latestMockMateResult.createdAt)}
                </span>
                <Link
                  to={`/reports/${latestMockMateResult.reportId}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontWeight: 600,
                    color: 'var(--cobalt)',
                  }}
                >
                  Report <ArrowRight size={13} />
                </Link>
              </>
            ) : (
              <span className="muted">No reports yet</span>
            )}
            <span className="dashboard-compact-meta-sep">·</span>
            <Link
              to="/history"
              style={{ fontWeight: 600, color: 'var(--text-secondary)' }}
            >
              All attempts →
            </Link>
          </div>

          <div className="dashboard-compact-meta">
            <Clock size={14} color="var(--cobalt)" />
            <span>
              {assessmentAccess.activeAssessment ? (
                'Session in progress'
              ) : student.sprintCompletionStatus === 'passed_mockmate_pending_mentor' ? (
                'Mentor review pending'
              ) : student.sprintCompletionStatus === 'completed' ? (
                'Sprint completed'
              ) : isCooldownActive ? (
                <>
                  <strong style={{ color: 'var(--text-primary)' }}>24-hour revision window</strong> ·
                  Unlocks at {formatDateTime(student.attemptUnlockAt)}
                </>
              ) : assessmentAccess.canStartNewCycle ? (
                'Ready for new cycle'
              ) : (
                'Available now'
              )}
            </span>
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

      {/* Sprint Syllabus Topics (Dropdown Accordion) */}
      <section className="card anim-fade-up stagger-4">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 16,
          }}
        >
          <div>
            <h2 className="section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <BookOpen size={18} color="var(--cobalt)" />
              Sprint Topics ({currentSprint.topics.length})
            </h2>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: '0.8rem' }}>
              Select a topic to inspect key concepts, objectives, and practical expectations.
            </p>
          </div>
          <span className="muted" style={{ fontSize: '0.82rem' }}>
            {student.grade} · Target ~{currentSprint.targetDurationMinutes} mins
          </span>
        </div>

        <div className="topic-accordion-list">
          {currentSprint.topics.map((topic) => {
            const isOpen = openTopicId === topic.id;
            const panelId = `topic-panel-${topic.id}`;
            return (
              <div
                key={topic.id}
                className={`topic-accordion-item${isOpen ? ' open' : ''}`}
              >
                <button
                  type="button"
                  className="topic-accordion-trigger"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() =>
                    setOpenTopicId((prev) => (prev === topic.id ? null : topic.id))
                  }
                >
                  <div className="topic-accordion-left">
                    <span className="topic-accordion-num">
                      {String(topic.order).padStart(2, '0')}.
                    </span>
                    <span className="topic-accordion-title">{topic.title}</span>
                  </div>

                  <div className="topic-accordion-meta">
                    <span className="topic-accordion-count">
                      {topic.keyConcepts.length} concepts
                    </span>
                    <span className="topic-accordion-chevron" aria-hidden="true">
                      <ChevronDown size={17} />
                    </span>
                  </div>
                </button>

                <div id={panelId} className="topic-accordion-collapse" aria-hidden={!isOpen}>
                  <div className="topic-accordion-inner">
                    <div className="topic-accordion-body">
                      {topic.keyConcepts.length > 0 && (
                        <div>
                          <h3 className="topic-detail-heading">Key Concepts</h3>
                          <ul className="topic-detail-list">
                            {topic.keyConcepts.map((concept) => (
                              <li key={concept}>{concept}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {topic.learningObjectives.length > 0 && (
                        <div>
                          <h3 className="topic-detail-heading">Learning Objectives</h3>
                          <ul className="topic-detail-list">
                            {topic.learningObjectives.map((obj) => (
                              <li key={obj}>{obj}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {topic.practicalExpectations.length > 0 && (
                        <div>
                          <h3 className="topic-detail-heading">Practical Expectations</h3>
                          <ul className="topic-detail-list">
                            {topic.practicalExpectations.map((exp) => (
                              <li key={exp}>{exp}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {assessmentAccess.revisionAccessUnlocked &&
                        topic.revisionResources.length > 0 && (
                          <div
                            style={{
                              gridColumn: '1 / -1',
                              padding: '12px 14px',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px dashed var(--cobalt-border)',
                              background: 'var(--cobalt-soft)',
                              fontSize: '0.82rem',
                              color: 'var(--cobalt-deep)',
                              lineHeight: 1.5,
                            }}
                          >
                            <strong>Revision Focus:</strong> {topic.revisionResources[0].summary}
                          </div>
                        )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}
