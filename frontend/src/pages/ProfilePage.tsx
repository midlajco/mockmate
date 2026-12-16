import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Clock,
  Code2,
  History,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, fetchDashboard, getCachedDashboard } from '../api/client';
import { MentorStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { DashboardResponse } from '../types/api';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString();
}

export function ProfilePage() {
  const { user, student: authStudent, logout, clearLocalSession } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardResponse | null>(() => getCachedDashboard());
  const [loading, setLoading] = useState(() => getCachedDashboard() === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchDashboard()
      .then((res) => setData(res))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          clearLocalSession();
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load profile details.');
      })
      .finally(() => setLoading(false));
  }, [clearLocalSession]);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const displayName = data?.student.name ?? authStudent?.name ?? 'Student';
  const displayBridgeonId = data?.student.bridgeonId ?? authStudent?.bridgeonId ?? '—';
  const displayGrade = data?.student.grade ?? authStudent?.grade ?? '—';

  return (
    <main className="page-wrap">
      <header className="page-header-bar anim-fade-up stagger-1">
        <div className="page-back-title">
          <Link to="/dashboard" className="back-icon-link" aria-label="Back to Dashboard">
            <ArrowLeft size={16} />
          </Link>
          <span>Profile</span>
        </div>

        <span className="pill info">
          <User size={13} />
          {displayBridgeonId}
        </span>
      </header>

      {error && (
        <div className="alert alert-err">
          <ShieldAlert size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Editorial Profile Identity Card */}
      <section
        className="card card-interactive anim-fade-up stagger-2"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 20,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
          <div
            className="cobalt-grain"
            style={{
              width: 72,
              height: 72,
              borderRadius: 999,
              color: 'var(--ivory)',
              display: 'grid',
              placeItems: 'center',
              fontFamily: 'var(--font-serif)',
              fontSize: '1.75rem',
              fontWeight: 600,
              letterSpacing: '0.02em',
              border: '1px solid rgba(24, 24, 27, 0.24)',
              boxShadow: '0 8px 24px rgba(24, 24, 27, 0.18)',
              flexShrink: 0,
            }}
            aria-hidden="true"
          >
            {getInitials(displayName)}
          </div>

          <div>
            <div className="editorial-kicker" style={{ marginBottom: 4 }}>
              Bridgeon Skillversity · {user?.isDeveloper ? 'Developer Access' : 'Student Account'}
            </div>
            <h1
              className="editorial-heading"
              style={{ margin: '0 0 6px', fontSize: 'clamp(1.7rem, 2.8vw, 2.15rem)' }}
            >
              {displayName}
            </h1>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="muted" style={{ fontSize: '0.86rem' }}>
                ID: <strong style={{ color: 'var(--text-primary)' }}>{displayBridgeonId}</strong>
              </span>
              <span className="muted">·</span>
              <span className="muted" style={{ fontSize: '0.86rem' }}>
                {displayGrade}
              </span>
              {user?.isDeveloper && (
                <span className="pill ok" style={{ fontSize: '0.72rem' }}>
                  <Code2 size={12} /> Developer Mode
                </span>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Link to="/history" className="btn btn-secondary btn-sm">
            <History size={14} />
            View History
          </Link>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleLogout}>
            <LogOut size={14} />
            Sign Out
          </button>
        </div>
      </section>

      {loading && !data ? (
        <div className="card muted">Loading academic and sprint summary...</div>
      ) : data ? (
        <>
          {/* 4-Column Academic Snapshot Strip */}
          <section className="grid-4-strip anim-fade-up stagger-3">
            <div className="strip-cell">
              <BookOpen size={18} color="var(--cobalt)" />
              <div style={{ minWidth: 0 }}>
                <div className="eyebrow" style={{ fontSize: '0.68rem' }}>
                  Current Sprint
                </div>
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: '0.88rem',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                  title={data.currentSprint.title}
                >
                  Sprint {String(data.currentSprint.order).padStart(2, '0')} ·{' '}
                  {data.currentSprint.title}
                </div>
              </div>
            </div>

            <div className="strip-cell">
              <ShieldCheck size={18} color="var(--cobalt)" />
              <div>
                <div className="eyebrow" style={{ fontSize: '0.68rem' }}>
                  Sprint Status
                </div>
                <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                  {data.student.displaySprintStatus}
                </div>
              </div>
            </div>

            <div className="strip-cell">
              <RefreshCw size={18} color="var(--cobalt)" />
              <div>
                <div className="eyebrow" style={{ fontSize: '0.68rem' }}>
                  Cycle &amp; Attempts
                </div>
                <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                  Cycle C{data.student.currentCycleNumber} · {data.student.attemptsUsed} / 2 used
                </div>
              </div>
            </div>

            <div className="strip-cell">
              <Award size={18} color="var(--cobalt)" />
              <div>
                <div className="eyebrow" style={{ fontSize: '0.68rem' }}>
                  Completed Records
                </div>
                <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                  {data.previousAttempts.length} attempt(s) · {data.previousReports.length} report(s)
                </div>
              </div>
            </div>
          </section>

          {/* 2-Column Account & Mentor Details */}
          <section className="grid-2 anim-fade-up stagger-4">
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h2 className="section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <User size={17} color="var(--cobalt)" />
                Account Information
              </h2>

              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {[
                  { label: 'Full Name', value: data.student.name },
                  { label: 'Bridgeon ID', value: data.student.bridgeonId },
                  { label: 'Grade / Track', value: data.student.grade },
                  { label: 'Role', value: user?.role ? user.role.toUpperCase() : 'STUDENT' },
                  { label: 'Sprint Code', value: data.currentSprint.code },
                ].map((row) => (
                  <div
                    key={row.label}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      padding: '11px 0',
                      borderBottom: '1px solid var(--border-light)',
                      fontSize: '0.86rem',
                    }}
                  >
                    <span className="muted">{row.label}</span>
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)', textAlign: 'right' }}>
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h2 className="section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Clock size={17} color="var(--cobalt)" />
                  Mentor &amp; Eligibility
                </h2>
                <MentorStatusBadge status={data.student.mentorReviewStatus} />
              </div>

              <div
                style={{
                  background: 'var(--bg-page)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  padding: '14px 16px',
                  fontSize: '0.85rem',
                  lineHeight: 1.55,
                  color: 'var(--text-secondary)',
                }}
              >
                <strong style={{ display: 'block', color: 'var(--text-primary)', marginBottom: 4 }}>
                  Assessment Eligibility
                </strong>
                {data.assessmentAccess.eligibilityReason}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    padding: '10px 0',
                    borderBottom: '1px solid var(--border-light)',
                    fontSize: '0.84rem',
                  }}
                >
                  <span className="muted">Mentor Review Updated</span>
                  <span style={{ fontWeight: 500 }}>
                    {formatDateTime(data.student.mentorReviewUpdatedAt)}
                  </span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    padding: '10px 0',
                    fontSize: '0.84rem',
                  }}
                >
                  <span className="muted">Attempts Remaining (Cycle)</span>
                  <span style={{ fontWeight: 600 }}>{data.student.attemptsRemaining} of 2</span>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'auto' }}>
                <Link
                  to="/dashboard"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    color: 'var(--cobalt)',
                  }}
                >
                  Return to Dashboard <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          </section>
        </>
      ) : null}
    </main>
  );
}
