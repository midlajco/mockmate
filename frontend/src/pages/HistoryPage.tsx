import { useEffect, useState } from 'react';
import { ArrowLeft, Download, FileText, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ApiError, fetchDashboard, getCachedDashboard, getReportPdfDownloadUrl } from '../api/client';
import { PreliminaryResultBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { DashboardResponse } from '../types/api';

export function HistoryPage() {
  const { clearLocalSession } = useAuth();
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
        setError(err instanceof Error ? err.message : 'Unable to load assessment history.');
      })
      .finally(() => setLoading(false));
  }, [clearLocalSession]);

  if (loading) {
    return (
      <main className="page-wrap">
        <div className="card">Loading your previous attempts and reports...</div>
      </main>
    );
  }

  if (error) {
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

  return (
    <main className="page-wrap">
      <header className="page-header-bar">
        <div className="page-back-title">
          <Link to="/dashboard" className="back-icon-link" aria-label="Back to Dashboard">
            <ArrowLeft size={16} />
          </Link>
          <span>Assessment History</span>
        </div>
        <span className="muted" style={{ fontSize: '0.84rem' }}>
          {data.student.name} · {data.student.bridgeonId}
        </span>
      </header>

      <section className="card">
        <h2 className="section-title" style={{ marginBottom: 14 }}>
          Assessment Attempts ({data.previousAttempts.length})
        </h2>

        {data.previousAttempts.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>No assessment attempts recorded yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Sprint</th>
                  <th>Cycle</th>
                  <th>Attempt</th>
                  <th>Stage</th>
                  <th>Status</th>
                  <th>Started</th>
                  <th>Result / Report</th>
                </tr>
              </thead>
              <tbody>
                {data.previousAttempts.map((a) => (
                  <tr key={a.id}>
                    <td style={{ fontWeight: 600 }}>{a.sprintTitle}</td>
                    <td>C{a.cycleNumber}</td>
                    <td>Attempt {a.attemptNumber}</td>
                    <td style={{ textTransform: 'capitalize' }}>{a.stage}</td>
                    <td>{a.status}</td>
                    <td>{new Date(a.startedAt).toLocaleString()}</td>
                    <td>
                      {a.reportId && a.preliminaryResult ? (
                        <Link to={`/reports/${a.reportId}`}>
                          <PreliminaryResultBadge result={a.preliminaryResult} />
                        </Link>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="section-title" style={{ marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
          <FileText size={18} color="var(--cobalt)" />
          Preliminary Reports ({data.previousReports.length})
        </h2>

        {data.previousReports.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>No reports generated yet.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {data.previousReports.map((r) => (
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
                  gap: 12,
                }}
              >
                <div style={{ maxWidth: 680 }}>
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>
                    {r.sprintTitle} — Cycle C{r.cycleNumber}, Attempt {r.attemptNumber}
                  </div>
                  <p className="muted" style={{ margin: '0 0 6px', fontSize: '0.85rem' }}>
                    {r.overallSummary}
                  </p>
                  <span className="muted" style={{ fontSize: '0.78rem' }}>
                    Generated on {new Date(r.createdAt).toLocaleString()}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <PreliminaryResultBadge result={r.preliminaryResult} />
                  <Link to={`/reports/${r.id}`} className="btn btn-secondary btn-sm">
                    Open Report
                  </Link>
                  {r.hasPdf && (
                    <a
                      href={getReportPdfDownloadUrl(r.id)}
                      className="btn btn-primary btn-sm"
                    >
                      <Download size={14} /> PDF
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
