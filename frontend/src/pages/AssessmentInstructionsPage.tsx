import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Info,
  ShieldAlert,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, fetchDashboard, getCachedDashboard, startAssessment } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { DashboardResponse } from '../types/api';

function formatLanguages(langs: string[]): string {
  return langs
    .map((l) => {
      const lower = l.toLowerCase();
      if (lower === 'javascript') return 'Node.js';
      if (lower === 'typescript') return 'TypeScript';
      return l.charAt(0).toUpperCase() + l.slice(1);
    })
    .join(', ');
}

export function AssessmentInstructionsPage() {
  const { clearLocalSession } = useAuth();
  const navigate = useNavigate();

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(() => getCachedDashboard());
  const [loading, setLoading] = useState(() => getCachedDashboard() === null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchDashboard()
      .then((res) => setDashboard(res))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          clearLocalSession();
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to check assessment eligibility.');
      })
      .finally(() => setLoading(false));
  }, [clearLocalSession]);

  async function handleStartOrResume() {
    setStarting(true);
    setError(null);
    try {
      await startAssessment();
      navigate('/assessment/session', { replace: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to start assessment. No attempt was consumed.'
      );
    } finally {
      setStarting(false);
    }
  }

  if (loading) {
    return (
      <main className="page-wrap" style={{ maxWidth: 880 }}>
        <div className="card muted">Loading assessment instructions...</div>
      </main>
    );
  }

  if (!dashboard) {
    return (
      <main className="page-wrap" style={{ maxWidth: 880 }}>
        <div className="alert alert-err">
          <ShieldAlert size={18} />
          <span>{error ?? 'Unable to load sprint details.'}</span>
        </div>
      </main>
    );
  }

  const { currentSprint, assessmentAccess } = dashboard;
  const hasActive = Boolean(assessmentAccess.activeAssessment);
  const canProceed = hasActive || assessmentAccess.isEligibleToTakeReview;
  const sprintLabel = `Sprint ${String(currentSprint.order).padStart(2, '0')}: ${currentSprint.title}`;

  return (
    <main className="page-wrap" style={{ maxWidth: 880 }}>
      <header className="page-header-bar anim-fade-up stagger-1">
        <div className="page-back-title">
          <Link to="/dashboard" className="back-icon-link" aria-label="Back to Dashboard">
            <ArrowLeft size={16} />
          </Link>
          <span>Assessment Briefing</span>
        </div>
        <span className="editorial-kicker">
          {currentSprint.topics.length} Topics · {currentSprint.targetDurationMinutes} Min
        </span>
      </header>

      <section className="card anim-fade-up stagger-2" style={{ display: 'flex', flexDirection: 'column', gap: 26, padding: 32 }}>
        {/* Editorial Sprint Headline */}
        <div>
          <div className="editorial-kicker" style={{ color: 'var(--cobalt)', marginBottom: 8 }}>
            Sprint {String(currentSprint.order).padStart(2, '0')} · Overview
          </div>
          <h1
            className="editorial-heading"
            style={{ margin: '0 0 8px', fontSize: 'clamp(1.75rem, 3vw, 2.2rem)' }}
          >
            {sprintLabel}
          </h1>
          <p className="muted" style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.55, maxWidth: 640 }}>
            {currentSprint.description}
          </p>
        </div>

        {error && (
          <div className="alert alert-err">
            <ShieldAlert size={18} />
            <span>{error}</span>
          </div>
        )}

        {/* Minimal 4-Column Hairline Specs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: 18,
            padding: '18px 0',
            borderTop: '1px solid var(--border)',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div>
            <div className="eyebrow" style={{ marginBottom: 4 }}>Duration</div>
            <div className="font-serif" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
              {currentSprint.targetDurationMinutes} mins
            </div>
          </div>
          <div>
            <div className="eyebrow" style={{ marginBottom: 4 }}>Format</div>
            <div className="font-serif" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
              Theory + Practical
            </div>
          </div>
          <div>
            <div className="eyebrow" style={{ marginBottom: 4 }}>Cycle Limit</div>
            <div className="font-serif" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
              2 attempts
            </div>
          </div>
          <div>
            <div className="eyebrow" style={{ marginBottom: 4 }}>Languages</div>
            <div className="font-serif" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
              {formatLanguages(currentSprint.supportedLanguages)}
            </div>
          </div>
        </div>

        {/* Two-Stage Flow */}
        <div className="grid-2" style={{ gap: 18 }}>
          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              padding: '20px 22px',
              background: 'var(--bg-page)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
              <span className="editorial-kicker" style={{ color: 'var(--cobalt)' }}>01 · Stage One</span>
              <span className="muted" style={{ fontSize: '0.76rem' }}>~ 40 min</span>
            </div>
            <h2 className="editorial-heading" style={{ margin: '0 0 8px', fontSize: '1.3rem' }}>
              Theory Interview
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.55 }}>
              Voice conversation assessing conceptual depth across {currentSprint.topics.length} topics.
              Non-penalized typing fallback unlocks automatically if voice recognition fails twice.
            </p>
          </div>

          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              padding: '20px 22px',
              background: 'var(--bg-page)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
              <span className="editorial-kicker" style={{ color: 'var(--cobalt)' }}>02 · Stage Two</span>
              <span className="muted" style={{ fontSize: '0.76rem' }}>~ 30 min</span>
            </div>
            <h2 className="editorial-heading" style={{ margin: '0 0 8px', fontSize: '1.3rem' }}>
              Practical Assessment
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.55 }}>
              Upload your project ZIP built locally and walk through static code inspection questions
              and architectural trade-offs with AI.
            </p>
          </div>
        </div>

        {/* Quiet Disclosure + Primary Action */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 20,
            flexWrap: 'wrap',
            paddingTop: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, flex: '1 1 320px', fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            <Info size={15} style={{ flexShrink: 0, marginTop: 2, color: 'var(--cobalt)' }} />
            <span>
              MockMate results are preliminary; your Bridgeon mentor retains final sprint authority.
              All confirmed answers autosave immediately.
            </span>
          </div>

          {!canProceed ? (
            <div className="pill warn">{assessmentAccess.eligibilityReason}</div>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: '12px 26px', fontSize: '0.9rem' }}
              onClick={handleStartOrResume}
              disabled={starting}
            >
              {starting
                ? 'Preparing Interview...'
                : hasActive
                  ? 'Resume Assessment'
                  : 'Start Assessment'}
              <ArrowRight size={16} />
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
