import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Code2,
  Database,
  Info,
  Layers,
  Mic,
  RefreshCw,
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
      <main className="page-wrap">
        <div className="card">Loading assessment instructions...</div>
      </main>
    );
  }

  if (!dashboard) {
    return (
      <main className="page-wrap">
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
    <main className="page-wrap" style={{ maxWidth: 960 }}>
      <header className="page-header-bar">
        <div className="page-back-title">
          <Link to="/dashboard" className="back-icon-link" aria-label="Back to Dashboard">
            <ArrowLeft size={16} />
          </Link>
          <span>Assessment Instructions</span>
        </div>
      </header>

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        {/* Sprint Title Row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: 'var(--bg-muted)',
              border: '1px solid var(--border)',
              display: 'grid',
              placeItems: 'center',
              color: 'var(--text-primary)',
              flexShrink: 0,
            }}
          >
            <Database size={20} />
          </div>
          <div>
            <h1 style={{ margin: '0 0 4px', fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.01em' }}>
              {sprintLabel}
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
              Read the instructions carefully before starting.
            </p>
          </div>
        </div>

        {error && (
          <div className="alert alert-err">
            <ShieldAlert size={18} />
            <span>{error}</span>
          </div>
        )}

        {/* 4-Column Key Specs Strip */}
        <div className="grid-4-strip">
          <div className="strip-cell">
            <Clock size={18} color="#4b5563" />
            <div>
              <div className="eyebrow" style={{ fontSize: '0.73rem' }}>
                Total Duration
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                {currentSprint.targetDurationMinutes} minutes
              </div>
            </div>
          </div>

          <div className="strip-cell">
            <Layers size={18} color="#4b5563" />
            <div>
              <div className="eyebrow" style={{ fontSize: '0.73rem' }}>
                Stages
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>Theory + Practical</div>
            </div>
          </div>

          <div className="strip-cell">
            <RefreshCw size={18} color="#4b5563" />
            <div>
              <div className="eyebrow" style={{ fontSize: '0.73rem' }}>
                Attempts
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>2 per cycle</div>
            </div>
          </div>

          <div className="strip-cell">
            <Code2 size={18} color="#4b5563" />
            <div>
              <div className="eyebrow" style={{ fontSize: '0.73rem' }}>
                Languages
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                {formatLanguages(currentSprint.supportedLanguages)}
              </div>
            </div>
          </div>
        </div>

        {/* Assessment Flow */}
        <div>
          <h2 style={{ margin: '0 0 12px', fontSize: '0.98rem', fontWeight: 700 }}>
            Assessment Flow
          </h2>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr auto 1fr',
              gap: 12,
              alignItems: 'center',
            }}
          >
            <div
              style={{
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                padding: '16px 18px',
                background: 'var(--bg-muted)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 12,
              }}
            >
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 9,
                  background: '#ffffff',
                  border: '1px solid var(--border)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}
              >
                <Mic size={16} />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: 4 }}>
                  Theory Interview{' '}
                  <span className="muted" style={{ fontWeight: 500, fontSize: '0.82rem' }}>
                    (~ 40 min)
                  </span>
                </div>
                <p className="muted" style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.45 }}>
                  A voice interview to assess your conceptual understanding across{' '}
                  {currentSprint.topics.length} topics. Non-penalized typing fallback unlocks if
                  voice recognition fails twice.
                </p>
              </div>
            </div>

            <ArrowRight size={18} color="#9ca3af" />

            <div
              style={{
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                padding: '16px 18px',
                background: 'var(--bg-muted)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 12,
              }}
            >
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 9,
                  background: '#ffffff',
                  border: '1px solid var(--border)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}
              >
                <Code2 size={16} />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: 4 }}>
                  Practical Assessment{' '}
                  <span className="muted" style={{ fontWeight: 500, fontSize: '0.82rem' }}>
                    (~ 30 min)
                  </span>
                </div>
                <p className="muted" style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.45 }}>
                  Submit your project (ZIP) built in your local IDE and answer AI questions based on
                  static code inspection.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Preliminary Disclosure + Start Action */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
            flexWrap: 'wrap',
            paddingTop: 6,
          }}
        >
          <div
            className="alert alert-info"
            style={{ flex: 1, minWidth: 260, fontSize: '0.82rem' }}
          >
            <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>Note:</strong> MockMate&apos;s PASS / FAIL result is preliminary. The Bridgeon
              mentor retains full authority over the official sprint review decision. Every
              confirmed answer autosaves immediately.
            </span>
          </div>

          {!canProceed ? (
            <div className="pill warn">{assessmentAccess.eligibilityReason}</div>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: '12px 22px', fontSize: '0.94rem' }}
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
