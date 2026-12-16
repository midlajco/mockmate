import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Download,
  Info,
  ShieldAlert,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import {
  ApiError,
  fetchReportDetail,
  getCachedReportDetail,
  getReportPdfDownloadUrl,
} from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import type { ReportDetailResponse } from '../types/api';

function BulletList({ items, emptyLabel = 'None' }: { items: string[]; emptyLabel?: string }) {
  if (items.length === 0) {
    return (
      <p className="muted" style={{ margin: 0 }}>
        {emptyLabel}
      </p>
    );
  }
  return (
    <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55, color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
      {items.map((item) => (
        <li key={item} style={{ marginBottom: 4 }}>
          {item}
        </li>
      ))}
    </ul>
  );
}

function computeOverallPercentage(report: ReportDetailResponse['report']): number {
  const scored = report.topicRatings.filter((tr) => tr.rating !== null);
  if (scored.length === 0) {
    return report.preliminaryResult === 'PASS' ? 75 : 40;
  }
  const avgOutOf5 = scored.reduce((sum, tr) => sum + (tr.rating ?? 0), 0) / scored.length;
  return Math.round((avgOutOf5 / 5) * 100);
}

export function ReportPreviewPage() {
  const { reportId } = useParams<{ reportId: string }>();
  const { clearLocalSession } = useAuth();
  const { announceReport } = useNotifications();
  const [data, setData] = useState<ReportDetailResponse | null>(() =>
    reportId ? getCachedReportDetail(reportId) : null
  );
  const [loading, setLoading] = useState(() =>
    reportId ? getCachedReportDetail(reportId) === null : true
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!reportId) return;
    const cached = getCachedReportDetail(reportId);
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    fetchReportDetail(reportId)
      .then((res) => {
        setData(res);
        announceReport(res.report);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          clearLocalSession();
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load report.');
      })
      .finally(() => setLoading(false));
  }, [reportId, clearLocalSession, announceReport]);

  if (loading) {
    return (
      <main className="page-wrap">
        <div className="card">Loading assessment report...</div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="page-wrap">
        <div className="alert alert-err">
          <ShieldAlert size={18} />
          <span>{error ?? 'Report not found.'}</span>
        </div>
        <div>
          <Link to="/history" className="btn btn-secondary btn-sm">
            <ArrowLeft size={15} /> Back to History
          </Link>
        </div>
      </main>
    );
  }

  const { report, transcripts } = data;
  const isPass = report.preliminaryResult === 'PASS';
  const overallPercent = computeOverallPercentage(report);
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (overallPercent / 100) * circumference;

  const shortDate = new Date(report.createdAt).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return (
    <main className="page-wrap">
      {/* Top Bar */}
      <header className="page-header-bar">
        <div className="page-back-title">
          <Link to="/history" className="back-icon-link" aria-label="Back to History">
            <ArrowLeft size={16} />
          </Link>
          <span>Assessment Report</span>
        </div>

        {report.hasPdf && (
          <a href={getReportPdfDownloadUrl(report.id)} className="btn btn-secondary btn-sm">
            <Download size={15} /> Download PDF
          </a>
        )}
      </header>

      {/* Preliminary Result Banner */}
      <section
        className="card card-sm anim-fade-up stagger-1"
        style={{
          background: isPass ? 'var(--success-bg)' : 'var(--danger-bg)',
          borderColor: isPass ? 'var(--success-border)' : 'var(--danger-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 999,
              background: isPass ? 'var(--cobalt)' : '#f5d7d4',
              color: isPass ? 'var(--ivory)' : 'var(--danger-text)',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            {isPass ? <CheckCircle2 size={22} /> : <AlertTriangle size={22} />}
          </div>
          <div>
            <div
              className="editorial-heading"
              style={{ fontSize: '1.35rem', color: 'var(--text-primary)' }}
            >
              Preliminary Result: {report.preliminaryResult}
            </div>
            <div className="muted" style={{ fontSize: '0.84rem', marginTop: 2 }}>
              Attempt {report.attemptNumber} • Cycle C{report.cycleNumber} • {shortDate} ·{' '}
              {report.sprintTitle}
            </div>
          </div>
        </div>

        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-md)',
            padding: '10px 14px',
            maxWidth: 400,
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            fontSize: '0.79rem',
            color: 'var(--text-secondary)',
            lineHeight: 1.45,
          }}
        >
          <Info size={15} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            <strong>Note:</strong> {report.preliminaryDisclosure}
          </span>
        </div>
      </section>

      {/* Main 2-Column Evaluation + Topic Ratings */}
      <section className="grid-2">
        {/* Overall Evaluation Donut Card */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            Overall Evaluation
          </h2>

          <div style={{ display: 'flex', alignItems: 'center', gap: 22, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', width: 112, height: 112, flexShrink: 0 }}>
              <svg width="112" height="112" viewBox="0 0 112 112" style={{ transform: 'rotate(-90deg)' }}>
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  fill="none"
                  stroke="var(--bg-subtle)"
                  strokeWidth="9"
                />
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  fill="none"
                  stroke={isPass ? 'var(--cobalt)' : '#9e2a22'}
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                />
              </svg>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'grid',
                  placeItems: 'center',
                  fontFamily: 'var(--font-serif)',
                  fontSize: '1.55rem',
                  fontWeight: 600,
                }}
              >
                {overallPercent}%
              </div>
            </div>

            <div style={{ flex: 1, minWidth: 200 }}>
              <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.55, color: 'var(--text-primary)' }}>
                {report.overallSummary}
              </p>
            </div>
          </div>

          <div
            style={{
              background: 'var(--bg-muted)',
              border: '1px solid var(--border-light)',
              borderRadius: 'var(--radius-md)',
              padding: '12px 14px',
              fontSize: '0.84rem',
              lineHeight: 1.5,
              color: 'var(--text-secondary)',
            }}
          >
            <strong style={{ color: 'var(--text-primary)' }}>
              Weighting ({report.weightingAndThreshold.theoryWeightPercent}% Theory /{' '}
              {report.weightingAndThreshold.practicalWeightPercent}% Practical):
            </strong>{' '}
            {report.evaluationReasoning}
          </div>
        </div>

        {/* Topic Ratings Horizontal Bar Card */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="section-title" style={{ margin: 0 }}>
              Topic Ratings
            </h2>
            <span className="muted" style={{ fontSize: '0.76rem' }}>
              1–5 Scale
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {report.topicRatings.map((tr) => {
              const pct = tr.rating !== null ? tr.rating * 20 : 0;
              return (
                <div key={tr.topicId} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(120px, 1.3fr) minmax(80px, 1fr) 56px',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <span
                      style={{
                        fontSize: '0.84rem',
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={`${tr.topicTitle} (${tr.status})`}
                    >
                      {tr.topicTitle}
                    </span>

                    <div className="progress-track" style={{ height: 6 }}>
                      <div
                        className="progress-fill"
                        style={{
                          width: `${pct}%`,
                          background: tr.rating === null ? 'var(--bg-subtle)' : undefined,
                        }}
                      />
                    </div>

                    <span
                      style={{
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        textAlign: 'right',
                        color: tr.rating === null ? 'var(--text-muted)' : 'var(--text-primary)',
                      }}
                    >
                      {tr.rating !== null ? `${pct}%` : 'N/A'}
                    </span>
                  </div>

                  {tr.status === 'Insufficient Evidence' && (
                    <span className="muted" style={{ fontSize: '0.73rem' }}>
                      Insufficient Evidence — no numerical score assigned
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Theory & Practical Summaries */}
      <section className="grid-2">
        <div className="card">
          <h2 className="section-title">
            Theory Results ({report.theoryResults.totalQuestions} question
            {report.theoryResults.totalQuestions === 1 ? '' : 's'})
          </h2>
          <p className="muted" style={{ lineHeight: 1.55, marginTop: 4 }}>
            {report.theoryResults.summary}
          </p>
          {report.theoryResults.strengths.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <strong style={{ fontSize: '0.85rem' }}>Theory Strengths</strong>
              <BulletList items={report.theoryResults.strengths} />
            </div>
          )}
          {report.theoryResults.gaps.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <strong style={{ fontSize: '0.85rem' }}>Theory Gaps</strong>
              <BulletList items={report.theoryResults.gaps} />
            </div>
          )}
        </div>

        <div className="card">
          <h2 className="section-title">
            Practical Results ({report.practicalResults.tasksEvaluated} task
            {report.practicalResults.tasksEvaluated === 1 ? '' : 's'})
          </h2>
          <p className="muted" style={{ lineHeight: 1.55, marginTop: 4 }}>
            {report.practicalResults.summary}
          </p>
          <p className="muted" style={{ fontSize: '0.82rem' }}>
            ZIP Submitted:{' '}
            <strong>
              {report.practicalResults.zipSubmitted ? 'Yes (cleaned up after report)' : 'No'}
            </strong>
          </p>
          <strong style={{ fontSize: '0.85rem' }}>Implementation Feedback</strong>
          <BulletList items={report.practicalResults.implementationFeedback} />
        </div>
      </section>

      {/* Strengths, Weaknesses, Revision & Limitations */}
      <section className="grid-2">
        <div className="card">
          <h2 className="section-title">Strengths</h2>
          <BulletList items={report.strengths} />
          <h2 className="section-title" style={{ marginTop: 18 }}>
            Weaknesses &amp; Areas to Improve
          </h2>
          <BulletList items={report.weaknesses} />
        </div>

        <div className="card">
          <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <BookOpen size={17} color="var(--cobalt)" /> Revision Recommendations
          </h2>
          <BulletList items={report.revisionRecommendations} />
          <h2 className="section-title" style={{ marginTop: 18 }}>
            Assumptions &amp; Limitations
          </h2>
          <BulletList items={report.assumptionsAndLimitations} />
        </div>
      </section>

      {/* Saved Interview Transcripts */}
      <section className="card">
        <h2 className="section-title">Saved Interview Transcripts ({transcripts.length})</h2>
        {transcripts.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No transcript turns recorded.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
            {transcripts.map((t) => (
              <div
                key={t.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  padding: 16,
                  background: 'var(--bg-page)',
                }}
              >
                <div className="muted" style={{ fontSize: '0.76rem', marginBottom: 4 }}>
                  #{t.sequenceNumber} · {t.stage.toUpperCase()}
                  {t.isFollowUp ? ' · FOLLOW-UP' : ''} ·{' '}
                  {t.inputMode === 'voice' ? 'Voice' : 'Typed Fallback (No Penalty)'}
                </div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: 4 }}>
                  Q: {t.questionText}
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.5 }}>
                  A: {t.transcriptText}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
