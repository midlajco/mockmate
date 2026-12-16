import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Code2,
  HelpCircle,
  LayoutGrid,
  LogOut,
  Menu,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { preloadRoute } from '../routes/routeLoaders';
import { MockMateLogo } from './MockMateLogo';

function formatNotifDate(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function Layout({ children }: { children: ReactNode }) {
  const { user, student, logout } = useAuth();
  const {
    notifications,
    unreadCount,
    readIds,
    soundEnabled,
    toggleSound,
    markAsRead,
    markAllRead,
  } = useNotifications();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifAnchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!notifOpen) return;

    function handlePointerDown(e: MouseEvent) {
      if (notifAnchorRef.current && !notifAnchorRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setNotifOpen(false);
      }
    }

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifOpen]);

  const isLoginRoute = location.pathname === '/login';

  if (isLoginRoute || !student) {
    return <>{children}</>;
  }

  async function handleLogout() {
    setMobileOpen(false);
    setNotifOpen(false);
    await logout();
    navigate('/login', { replace: true });
  }

  const isAssessmentPath = location.pathname.startsWith('/assessment');
  const isProfilePath = location.pathname === '/profile';

  const navItems = (
    <>
      <NavLink
        to="/dashboard"
        className={({ isActive }) => `navbar-link${isActive ? ' active' : ''}`}
        onMouseEnter={() => preloadRoute('/dashboard')}
        onFocus={() => preloadRoute('/dashboard')}
        onClick={() => setMobileOpen(false)}
      >
        <LayoutGrid size={15} />
        <span>Dashboard</span>
      </NavLink>

      <NavLink
        to="/assessment/instructions"
        className={() => `navbar-link${isAssessmentPath ? ' active' : ''}`}
        onMouseEnter={() => preloadRoute('/assessment/instructions')}
        onFocus={() => preloadRoute('/assessment/instructions')}
        onClick={() => setMobileOpen(false)}
      >
        <ClipboardCheck size={15} />
        <span>Assessment</span>
      </NavLink>

      <NavLink
        to="/system"
        className={({ isActive }) => `navbar-link${isActive ? ' active' : ''}`}
        onMouseEnter={() => preloadRoute('/system')}
        onFocus={() => preloadRoute('/system')}
        onClick={() => setMobileOpen(false)}
      >
        <HelpCircle size={15} />
        <span>Help</span>
      </NavLink>

      {user?.isDeveloper && (
        <NavLink
          to="/developer"
          className={({ isActive }) => `navbar-link${isActive ? ' active' : ''}`}
          onMouseEnter={() => preloadRoute('/developer')}
          onFocus={() => preloadRoute('/developer')}
          onClick={() => setMobileOpen(false)}
        >
          <Code2 size={15} />
          <span>Developer</span>
        </NavLink>
      )}
    </>
  );

  return (
    <div className="shell-layout">
      {/* Two-Tier Cobalt Editorial Masthead & Navbar */}
      <header className="top-navbar">
        {/* Top Row: Centered MockMate · Bridgeon Skillversity */}
        <div className="top-navbar-masthead">
          <div className="navbar-left-meta">
            <span>Sprint Portal</span>
          </div>

          <Link
            to="/dashboard"
            className="brand-lockup"
            aria-label="MockMate Dashboard"
            onClick={() => setMobileOpen(false)}
          >
            <MockMateLogo size="md" tone="light" />
          </Link>

          <div className="navbar-right">
            {/* Notification Bell + Popover */}
            <div className="notification-anchor" ref={notifAnchorRef}>
              <button
                type="button"
                className={`navbar-icon-btn${notifOpen ? ' active' : ''}`}
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Notifications"
                aria-expanded={notifOpen}
                title="Notifications (PASS / FAIL & Status)"
              >
                <Bell size={16} />
                {unreadCount > 0 && (
                  <span className="navbar-notif-badge">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="notification-popover" role="dialog" aria-label="Notifications list">
                  <div className="notification-popover-head">
                    <div>
                      <strong style={{ fontSize: '0.9rem', fontFamily: 'var(--font-serif)', letterSpacing: '-0.01em' }}>
                        Notifications
                      </strong>
                      <div className="muted" style={{ fontSize: '0.72rem' }}>
                        {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 30, height: 30 }}
                        onClick={toggleSound}
                        title={soundEnabled ? 'Mute notification sound' : 'Unmute notification sound'}
                        aria-label={soundEnabled ? 'Mute notification sound' : 'Unmute notification sound'}
                      >
                        {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                      </button>

                      {unreadCount > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ padding: '4px 10px', fontSize: '0.73rem' }}
                          onClick={markAllRead}
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="notification-popover-list">
                    {notifications.length === 0 ? (
                      <div style={{ padding: '24px 18px', textAlign: 'center' }}>
                        <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
                          No notifications yet. Your PASS and FAIL assessment updates will appear here.
                        </p>
                      </div>
                    ) : (
                      notifications.map((n) => {
                        const isUnread = !readIds.has(n.id);
                        const isPass = n.kind === 'pass';
                        const isFail = n.kind === 'fail';
                        const isWarn = n.kind === 'warn';
                        return (
                          <Link
                            key={n.id}
                            to={n.href ?? '/dashboard'}
                            className={`notification-item${isUnread ? ' unread' : ''}`}
                            onClick={() => {
                              markAsRead(n.id);
                              setNotifOpen(false);
                            }}
                          >
                            <div
                              style={{
                                marginTop: 2,
                                flexShrink: 0,
                                color: isPass
                                  ? '#195936'
                                  : isFail
                                    ? '#9e2a22'
                                    : isWarn
                                      ? '#855008'
                                      : 'var(--cobalt)',
                              }}
                            >
                              {isPass ? (
                                <CheckCircle2 size={16} />
                              ) : isFail ? (
                                <AlertTriangle size={16} />
                              ) : isWarn ? (
                                <Clock size={16} />
                              ) : (
                                <Bell size={16} />
                              )}
                            </div>

                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  marginBottom: 3,
                                }}
                              >
                                <span
                                  className={`pill ${
                                    isPass ? 'ok' : isFail ? 'err' : isWarn ? 'warn' : 'info'
                                  }`}
                                  style={{ padding: '1px 7px', fontSize: '0.65rem', fontWeight: 700 }}
                                >
                                  {n.badgeLabel}
                                </span>
                                <span className="muted" style={{ fontSize: '0.7rem' }}>
                                  {formatNotifDate(n.createdAt)}
                                </span>
                              </div>

                              <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 2 }}>
                                {n.title}
                              </div>
                              <div
                                className="muted"
                                style={{
                                  fontSize: '0.76rem',
                                  lineHeight: 1.4,
                                  display: '-webkit-box',
                                  WebkitLineClamp: 2,
                                  WebkitBoxOrient: 'vertical',
                                  overflow: 'hidden',
                                }}
                              >
                                {n.message}
                              </div>
                            </div>
                          </Link>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Icon Only */}
            <Link
              to="/profile"
              className={`navbar-icon-btn${isProfilePath ? ' active' : ''}`}
              title={`Profile — ${student.name} (${student.bridgeonId})`}
              aria-label="Profile"
              onMouseEnter={() => preloadRoute('/profile')}
              onFocus={() => preloadRoute('/profile')}
              onClick={() => {
                setMobileOpen(false);
                setNotifOpen(false);
              }}
            >
              <User size={16} />
            </Link>

            <button
              type="button"
              className="navbar-logout-btn"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={15} />
            </button>

            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {/* Bottom Row: Centered Underlined Navigation Links */}
        <div className="top-navbar-navrow">
          <div className="top-navbar-navrow-inner">
            <nav className="navbar-nav" aria-label="Primary Navigation">
              {navItems}
            </nav>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="mobile-nav-drawer">
            <nav className="mobile-nav-links" aria-label="Mobile Navigation">
              {navItems}
            </nav>

            <div className="mobile-nav-footer">
              <Link
                to="/profile"
                onClick={() => setMobileOpen(false)}
                className="navbar-icon-btn"
                aria-label="Profile"
                title="Profile"
              >
                <User size={16} />
              </Link>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleLogout}
                style={{
                  background: 'rgba(244, 242, 236, 0.14)',
                  borderColor: 'rgba(244, 242, 236, 0.28)',
                  color: '#F4F2EC',
                }}
              >
                <LogOut size={14} />
                Sign out
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Warm Paper Main Canvas */}
      <div className="shell-main" key={location.pathname}>
        {children}
      </div>
    </div>
  );
}
