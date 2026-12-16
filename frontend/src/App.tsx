import { Suspense, lazy, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import { routeLoaders } from './routes/routeLoaders';

const LoginPage = lazy(routeLoaders.login);
const DashboardPage = lazy(routeLoaders.dashboard);
const AssessmentInstructionsPage = lazy(routeLoaders.instructions);
const AssessmentSessionPage = lazy(routeLoaders.session);
const ReportPreviewPage = lazy(routeLoaders.reportDetail);
const HistoryPage = lazy(routeLoaders.history);
const ProfilePage = lazy(routeLoaders.profile);
const SystemReadinessPage = lazy(routeLoaders.system);
const DeveloperPage = lazy(routeLoaders.developer);

function RouteLoadingFallback() {
  return (
    <main className="page-wrap">
      <div className="card">Loading...</div>
    </main>
  );
}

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
  const { student } = useAuth();
  if (student) {
    return <Navigate to="/dashboard" replace />;
  }
  return <LoginPage />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <NotificationProvider>
          <Layout>
            <Suspense fallback={<RouteLoadingFallback />}>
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
                <Route path="/reports" element={<Navigate to="/history" replace />} />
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
                <Route
                  path="/profile"
                  element={
                    <ProtectedRoute>
                      <ProfilePage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/system" element={<SystemReadinessPage />} />
                <Route
                  path="/developer"
                  element={
                    <ProtectedRoute>
                      <DeveloperPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>
            </Suspense>
          </Layout>
        </NotificationProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
