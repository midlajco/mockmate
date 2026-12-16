import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, Code2, HelpCircle, ServerCrash } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchHealth, getCachedHealth } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { HealthResponse } from '../types/api';

export function SystemReadinessPage() {
  const { student } = useAuth();
  const [health, setHealth] = useState<HealthResponse | null>(() => getCachedHealth());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => getCachedHealth() === null);

  useEffect(() => {
    fetchHealth()
      .then((data) => {
        setHealth(data);
        setError(null);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Unable to reach MockMate backend');
      })
      .finally(() => setLoading(false));
  }, []);

  const readinessEntries = health
    ? [
        { label: 'MongoDB Database', item: health.readiness.database },
        { label: 'Session Security', item: health.readiness.session },
        { label: 'Google Gemini AI', item: health.readiness.gemini },
        { label: 'Speech-to-Text (STT)', item: health.readiness.speechToText },
        { label: 'Text-to-Speech (TTS)', item: health.readiness.textToSpeech },
        { label: 'Private File Storage', item: health.readiness.r2Storage },
      ]
    : [];

  return (
    <main className="page-wrap">
      <header className="page-header-bar">
        <div className="page-back-title">
          <Link to="/dashboard" className="back-icon-link" aria-label="Back to Dashboard">
            <ArrowLeft size={16} />
          </Link>
          <span>Help &amp; System Readiness</span>
        </div>
      </header>

      <section className="card">
        <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <HelpCircle size={18} color="var(--cobalt)" />
          How MockMate Works
        </h2>
        <div className="grid-2" style={{ marginTop: 12 }}>
          <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: 16, background: 'var(--bg-page)' }}>
            <strong style={{ fontSize: '0.9rem' }}>2 Attempts per Cycle</strong>
            <p className="muted" style={{ margin: '6px 0 0', fontSize: '0.84rem', lineHeight: 1.5 }}>
              If Attempt 1 results in a preliminary FAIL, revision materials unlock for a 24-hour
              study window before Attempt 2 becomes available.
            </p>
          </div>
          <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: 16, background: 'var(--bg-page)' }}>
            <strong style={{ fontSize: '0.9rem' }}>Preliminary AI Review</strong>
            <p className="muted" style={{ margin: '6px 0 0', fontSize: '0.84rem', lineHeight: 1.5 }}>
              MockMate prepares you for your official Bridgeon sprint review. Your actual Bridgeon
              mentor retains final authority over sprint progression.
            </p>
          </div>
        </div>
      </section>

      <section className="card">
        <h2 className="section-title">Platform Service Readiness</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Live non-secret configuration and database connectivity check for MockMate services.
        </p>

        {loading && <p className="muted">Checking backend readiness...</p>}

        {error && (
          <div className="alert alert-err" style={{ marginTop: 12 }}>
            <ServerCrash size={16} />
            <span>Backend unreachable: {error}</span>
          </div>
        )}

        {health && (
          <>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14, marginBottom: 16 }}>
              <span className="pill ok">
                <CheckCircle2 size={14} />
                API: {health.status.toUpperCase()} ({health.environment})
              </span>
              <span className={`pill ${health.databaseState === 'connected' ? 'ok' : 'warn'}`}>
                DB Connection: {health.databaseState}
              </span>
            </div>

            <div className="grid-2">
              {readinessEntries.map(({ label, item }) => (
                <div
                  key={label}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    padding: '15px 17px',
                    background: 'var(--bg-page)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <strong style={{ fontSize: '0.9rem' }}>{label}</strong>
                  <span className={`pill ${item.configured ? 'ok' : 'warn'}`}>
                    {item.configured ? (
                      <>
                        <CheckCircle2 size={13} /> Configured
                      </>
                    ) : (
                      <>
                        <AlertTriangle size={13} /> Pending Config
                      </>
                    )}
                  </span>
                  {item.reason && (
                    <span className="muted" style={{ fontSize: '0.8rem' }}>
                      {item.reason}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {student && (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Link
            to="/developer"
            className="muted"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.8rem',
            }}
          >
            <Code2 size={14} />
            Developer Console
          </Link>
        </div>
      )}
    </main>
  );
}
