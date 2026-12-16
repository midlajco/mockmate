import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, FileText, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ApiError, fetchReports, getCachedReports, getReportPdfDownloadUrl } from '../api/client';
import { PreliminaryResultBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { ReportSummaryDto } from '../types/api';

export function ReportsPage() {
  const { clearLocalSession } = useAuth();
  const [reports, setReports] = useState<ReportSummaryDto[]>(() => getCachedReports() ?? []);
  const [loading, setLoading] = useState(() => getCachedReports() === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchReports()
      .then((res) => setReports(res.reports))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          clearLocalSession();
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load reports.');
      })
      .finally(() => setLoading(false));
  }, [clearLocalSession]);

  if (loading) {
    return (
      <main className="page-wrap">
        <div className="card">Loading preliminary assessment reports...</div>
      </main>
    );
  }

  return (
    <main className="page-wrap">
      <header className="page-header-bar">
        <div className="page-back-title">
          <Link to="/dashboard" className="back-icon-link" aria-label="Back to Dashboard">
            <ArrowLeft size={16} />
          </Link>
          <span>Assessment Reports</span>
        </div>
      </header>

      {error && (
        <div className="alert alert-err">
          <ShieldAlert size={18} />
          <span>{error}</span>
        </div>
      )}

      <section className="card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 14,
          }}
        >
          <h2 className="section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileText size={18} color="var(--cobalt)" />
            Preliminary Reports ({reports.length})
          </h2>
        </div>

        {reports.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No reports generated yet. Complete an assessment to view your preliminary report and PDF.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {reports.map((r) => (
              <div
                key={r.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  padding: 18,
                  background: 'var(--bg-page)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 14,
                }}
              >
                <div style={{ maxWidth: 680 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
                    <PreliminaryResultBadge result={r.preliminaryResult} />
                    <strong style={{ fontSize: '0.96rem' }}>
                      {r.sprintTitle} — Cycle C{r.cycleNumber}, Attempt {r.attemptNumber}
                    </strong>
                  </div>
                  <p className="muted" style={{ margin: '0 0 6px', fontSize: '0.85rem', lineHeight: 1.5 }}>
                    {r.overallSummary}
                  </p>
                  <span className="muted" style={{ fontSize: '0.78rem' }}>
                    {new Date(r.createdAt).toLocaleString()}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {r.hasPdf && (
                    <a
                      href={getReportPdfDownloadUrl(r.id)}
                      className="btn btn-secondary btn-sm"
                    >
                      <Download size={14} /> PDF
                    </a>
                  )}
                  <Link to={`/reports/${r.id}`} className="btn btn-primary btn-sm">
                    Open Report <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
