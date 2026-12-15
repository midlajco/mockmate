import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AssessmentInstructionsPage } from './pages/AssessmentInstructionsPage';
import { AssessmentSessionPage } from './pages/AssessmentSessionPage';
import { DashboardPage } from './pages/DashboardPage';
import { HistoryPage } from './pages/HistoryPage';
import { LoginPage } from './pages/LoginPage';
import { ReportPreviewPage } from './pages/ReportPreviewPage';
import { ReportsPage } from './pages/ReportsPage';
import { SystemReadinessPage } from './pages/SystemReadinessPage';

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { student, loading } = useAuth();
  if (loading) {
    return (
      <main className="page-wrap">
        <div className="card">Verifying session...</div>
      </main>
    );
  }
  if (!student) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

function PublicOnlyLoginRoute() {
  const { student, loading } = useAuth();
  if (loading) {
    return (
      <main className="login-split">
        <div className="login-form-side">
          <div className="muted">Checking session...</div>
        </div>
      </main>
    );
  }
  if (student) {
    return <Navigate to="/dashboard" replace />;
  }
  return <LoginPage />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/login" element={<PublicOnlyLoginRoute />} />
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <DashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/assessment/instructions"
              element={
                <ProtectedRoute>
                  <AssessmentInstructionsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/assessment/session"
              element={
                <ProtectedRoute>
                  <AssessmentSessionPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports"
              element={
                <ProtectedRoute>
                  <ReportsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports/:reportId"
              element={
                <ProtectedRoute>
                  <ReportPreviewPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/history"
              element={
                <ProtectedRoute>
                  <HistoryPage />
                </ProtectedRoute>
              }
            />
            <Route path="/system" element={<SystemReadinessPage />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
