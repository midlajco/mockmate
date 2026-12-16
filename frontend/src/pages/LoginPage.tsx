import { useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { ArrowDown, ArrowRight, Eye, EyeOff, Lock, ShieldAlert, User } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { MockMateLogo } from '../components/MockMateLogo';
import { useAuth } from '../context/AuthContext';

const EDITORIAL_PILLARS = [
  {
    key: 'Theory.',
    headline: ['Interviews', 'worth', 'mastering.'],
    copy: 'Voice-first conceptual assessments crafted for Bridgeon engineers seeking depth over memorization.',
  },
  {
    key: 'Practical.',
    headline: ['Code', 'worth', 'defending.'],
    copy: 'Submit your local build and walk through architecture, edge cases, and static findings with AI.',
  },
  {
    key: 'Reports.',
    headline: ['Feedback', 'worth', 'keeping.'],
    copy: 'Structured topic ratings, transcript archives, and mentor-ready PDF dossiers after every sprint.',
  },
] as const;

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const idInputRef = useRef<HTMLInputElement | null>(null);

  const [bridgeonId, setBridgeonId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activePillar, setActivePillar] = useState(0);
  const [parallax, setParallax] = useState({ x: 0, y: 0 });

  function handleHeroMouseMove(e: MouseEvent<HTMLElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setParallax({ x: nx * 16, y: ny * 10 });
  }

  function handleHeroMouseLeave() {
    setParallax({ x: 0, y: 0 });
  }

  function handleDiscoverClick() {
    idInputRef.current?.focus();
    idInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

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

  const currentPillar = EDITORIAL_PILLARS[activePillar];

  return (
    <main className="login-split">
      {/* Left Cobalt Editorial Stage */}
      <section
        className="login-hero"
        onMouseMove={handleHeroMouseMove}
        onMouseLeave={handleHeroMouseLeave}
      >
        {/* Top Editorial Bar */}
        <div className="login-hero-topbar anim-fade-up stagger-1">
          <MockMateLogo size="md" tone="light" />
          <nav className="login-hero-nav" aria-label="Assessment pillars">
            {EDITORIAL_PILLARS.map((pillar, idx) => (
              <button
                key={pillar.key}
                type="button"
                onClick={() => setActivePillar(idx)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: '2px 0',
                  fontFamily: 'inherit',
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  color: activePillar === idx ? '#F4F2EC' : 'rgba(244, 242, 236, 0.62)',
                  borderBottom:
                    activePillar === idx ? '1px solid rgba(244, 242, 236, 0.7)' : '1px solid transparent',
                  transition: 'color 0.24s ease, border-color 0.24s ease',
                }}
              >
                {pillar.key}
              </button>
            ))}
          </nav>
        </div>

        {/* Centered Editorial Thesis */}
        <div className="login-hero-center" key={currentPillar.key}>
          <h2 className="login-hero-headline">
            {currentPillar.headline.map((line, i) => (
              <span className="anim-curtain-wrap" key={line}>
                <span
                  className="anim-curtain"
                  style={{ animationDelay: `${0.06 + i * 0.08}s` }}
                >
                  {line}
                </span>
              </span>
            ))}
          </h2>

          <p className="login-hero-copy anim-fade-up stagger-3">{currentPillar.copy}</p>

          <button
            type="button"
            className="login-discover-link anim-fade-up stagger-4"
            onClick={handleDiscoverClick}
          >
            <span>Discover</span>
            <span className="login-discover-circle" aria-hidden="true">
              <ArrowDown size={13} strokeWidth={1.6} />
            </span>
          </button>
        </div>

        {/* Monumental Cropped Display Wordmark */}
        <div
          className="login-monumental-wrap"
          aria-hidden="true"
          style={{
            transform: `translate3d(${parallax.x}px, ${parallax.y}px, 0)`,
            transition: 'transform 0.6s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <div className="login-monumental-word">MockMate</div>
        </div>
      </section>

      {/* Right Warm Ivory Sign-In Form */}
      <section className="login-form-side">
        <div className="login-form-topbar anim-fade-up stagger-1">
          <span>Skillversity Portal</span>
          <span>Sprint Edition</span>
        </div>

        <div className="login-form-box">
          <div className="anim-fade-up stagger-1">
            <div className="editorial-kicker" style={{ marginBottom: 10 }}>
              Student Access
            </div>
            <h1 className="login-form-title">Welcome.</h1>
            <p className="muted" style={{ margin: '0 0 28px', fontSize: '0.92rem', lineHeight: 1.5 }}>
              Sign in with your Bridgeon account to begin or resume your sprint assessment.
            </p>
          </div>

          {error && (
            <div className="alert alert-err anim-scale-in" style={{ marginBottom: 20 }} role="alert">
              <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="form-field anim-fade-up stagger-2">
              <label htmlFor="bridgeonId" className="form-label">
                Bridgeon ID
              </label>
              <div className="input-wrap">
                <span className="input-icon-left">
                  <User size={16} strokeWidth={1.7} />
                </span>
                <input
                  ref={idInputRef}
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

            <div className="form-field anim-fade-up stagger-3">
              <label htmlFor="password" className="form-label">
                Password
              </label>
              <div className="input-wrap">
                <span className="input-icon-left">
                  <Lock size={16} strokeWidth={1.7} />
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

            <div className="anim-fade-up stagger-4">
              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: 10, padding: '13px 20px', fontSize: '0.92rem' }}
                disabled={submitting}
              >
                {submitting ? 'Signing in...' : 'Sign In'}
                <ArrowRight size={16} />
              </button>
            </div>
          </form>

          <p
            className="muted anim-fade-up stagger-5"
            style={{
              textAlign: 'center',
              marginTop: 22,
              fontSize: '0.82rem',
            }}
          >
            Forgot your password? Contact your mentor.
          </p>
        </div>

        <div className="login-form-footer anim-fade-up stagger-5">
          <span>Preliminary AI Evaluation</span>
          <span>Autosaved Sessions</span>
        </div>
      </section>
    </main>
  );
}
