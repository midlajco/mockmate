import { useState, type ReactNode } from 'react';
import {
  ClipboardCheck,
  Code2,
  FileText,
  HelpCircle,
  History,
  LayoutGrid,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { preloadRoute } from '../routes/routeLoaders';
import { MockMateLogo } from './MockMateLogo';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function Layout({ children }: { children: ReactNode }) {
  const { user, student, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isLoginRoute = location.pathname === '/login';

  if (isLoginRoute || !student) {
    return <>{children}</>;
  }

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const isAssessmentPath = location.pathname.startsWith('/assessment');
  const isReportsPath = location.pathname.startsWith('/reports');

  return (
    <div className="shell-layout">
      {/* Mobile Header */}
      <header className="mobile-topbar">
        <MockMateLogo size="sm" />
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X size={18} /> : <Menu size={18} />}
        </button>
      </header>

      <div
        className={`sidebar-backdrop${mobileOpen ? ' open' : ''}`}
        onClick={() => setMobileOpen(false)}
      />

      {/* Dark Left Sidebar */}
      <aside className={`sidebar${mobileOpen ? ' open' : ''}`}>
        <div className="sidebar-top">
          <div className="brand-lockup">
            <MockMateLogo size="md" />
          </div>

          <nav className="sidebar-nav" aria-label="Primary Navigation">
            <NavLink
              to="/dashboard"
              className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}
              onMouseEnter={() => preloadRoute('/dashboard')}
              onFocus={() => preloadRoute('/dashboard')}
              onClick={() => setMobileOpen(false)}
            >
              <LayoutGrid size={17} />
              <span>Dashboard</span>
            </NavLink>

            <NavLink
              to="/assessment/instructions"
              className={() => `sidebar-link${isAssessmentPath ? ' active' : ''}`}
              onMouseEnter={() => preloadRoute('/assessment/instructions')}
              onFocus={() => preloadRoute('/assessment/instructions')}
              onClick={() => setMobileOpen(false)}
            >
              <ClipboardCheck size={17} />
              <span>Assessment</span>
            </NavLink>

            <NavLink
              to="/reports"
              className={() => `sidebar-link${isReportsPath ? ' active' : ''}`}
              onMouseEnter={() => preloadRoute('/reports')}
              onFocus={() => preloadRoute('/reports')}
              onClick={() => setMobileOpen(false)}
            >
              <FileText size={17} />
              <span>Reports</span>
            </NavLink>

            <NavLink
              to="/history"
              className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}
              onMouseEnter={() => preloadRoute('/history')}
              onFocus={() => preloadRoute('/history')}
              onClick={() => setMobileOpen(false)}
            >
              <History size={17} />
              <span>History</span>
            </NavLink>

            <NavLink
              to="/system"
              className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}
              onMouseEnter={() => preloadRoute('/system')}
              onFocus={() => preloadRoute('/system')}
              onClick={() => setMobileOpen(false)}
            >
              <HelpCircle size={17} />
              <span>Help</span>
            </NavLink>

            {user?.isDeveloper && (
              <NavLink
                to="/developer"
                className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}
                onMouseEnter={() => preloadRoute('/developer')}
                onFocus={() => preloadRoute('/developer')}
                onClick={() => setMobileOpen(false)}
              >
                <Code2 size={17} />
                <span>Developer</span>
              </NavLink>
            )}
          </nav>
        </div>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <div className="sidebar-avatar" aria-hidden="true">
              {getInitials(student.name)}
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="sidebar-user-name">{student.name}</div>
              <div className="sidebar-user-id">{student.bridgeonId}</div>
            </div>
          </div>
          <button
            type="button"
            className="sidebar-logout-btn"
            onClick={handleLogout}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>

      {/* Light Main Canvas */}
      <div className="shell-main">{children}</div>
    </div>
  );
}
