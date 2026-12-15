import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, ShieldAlert, User } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { MockMateLogo } from '../components/MockMateLogo';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [bridgeonId, setBridgeonId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!bridgeonId.trim() || !password) {
      setError('Please enter both your Bridgeon ID and password.');
      return;
    }

    setSubmitting(true);
    try {
      await login(bridgeonId.trim(), password);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to sign in right now. Please check your connection.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-split">
      {/* Left Dark Branding Panel */}
      <section className="login-hero">
        <div className="login-hero-content">
          <MockMateLogo size="lg" />
          <p
            style={{
              marginTop: 28,
              fontSize: '1.12rem',
              lineHeight: 1.55,
              color: '#d1d5db',
              fontWeight: 400,
            }}
          >
            AI-powered sprint assessment
            <br />
            for Bridgeon students.
          </p>
        </div>

        {/* Glowing Lime Dotted Wave Graphic */}
        <svg
          className="login-hero-wave"
          viewBox="0 0 600 240"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="limeGlow" cx="38%" cy="62%" r="55%">
              <stop offset="0%" stopColor="#c4fa1f" stopOpacity="0.45" />
              <stop offset="55%" stopColor="#84cc16" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#0a0c0e" stopOpacity="0" />
            </radialGradient>
            <pattern id="limeDots" width="10" height="10" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1.1" fill="#c4fa1f" fillOpacity="0.48" />
            </pattern>
            <clipPath id="waveClip">
              <path d="M0,150 C110,75 210,195 330,115 C440,42 520,165 600,110 L600,240 L0,240 Z" />
            </clipPath>
          </defs>
          <rect width="600" height="240" fill="url(#limeGlow)" />
          <g clipPath="url(#waveClip)">
            <rect width="600" height="240" fill="url(#limeGlow)" />
            <rect width="600" height="240" fill="url(#limeDots)" />
          </g>
          <path
            d="M0,150 C110,75 210,195 330,115 C440,42 520,165 600,110"
            fill="none"
            stroke="#c4fa1f"
            strokeOpacity="0.45"
            strokeWidth="1.5"
          />
          <path
            d="M0,175 C130,105 225,215 350,145 C460,82 535,180 600,138"
            fill="none"
            stroke="#84cc16"
            strokeOpacity="0.28"
            strokeWidth="1"
          />
        </svg>
      </section>

      {/* Right Light Form Panel */}
      <section className="login-form-side">
        <div className="login-form-box">
          <h1
            style={{
              margin: '0 0 6px',
              fontSize: '1.65rem',
              fontWeight: 700,
              letterSpacing: '-0.02em',
            }}
          >
            Welcome to MockMate
          </h1>
          <p className="muted" style={{ margin: '0 0 26px', fontSize: '0.9rem' }}>
            Sign in with your Bridgeon account to continue.
          </p>

          {error && (
            <div className="alert alert-err" style={{ marginBottom: 18 }} role="alert">
              <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="form-field">
              <label htmlFor="bridgeonId" className="form-label">
                Bridgeon ID
              </label>
              <div className="input-wrap">
                <span className="input-icon-left">
                  <User size={16} />
                </span>
                <input
                  id="bridgeonId"
                  type="text"
                  className="input has-left-icon"
                  placeholder="BRG-2026-001"
                  autoComplete="username"
                  value={bridgeonId}
                  onChange={(e) => setBridgeonId(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="password" className="form-label">
                Password
              </label>
              <div className="input-wrap">
                <span className="input-icon-left">
                  <Lock size={16} />
                </span>
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  className="input has-left-icon has-right-icon"
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  className="input-icon-right"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', marginTop: 8, padding: '12px 18px', fontSize: '0.94rem' }}
              disabled={submitting}
            >
              {submitting ? 'Signing in...' : 'Sign In'}
              <ArrowRight size={16} />
            </button>
          </form>

          <p
            className="muted"
            style={{
              textAlign: 'center',
              marginTop: 20,
              fontSize: '0.82rem',
            }}
          >
            Forgot your password? Contact your mentor.
          </p>
        </div>
      </section>
    </main>
  );
}
