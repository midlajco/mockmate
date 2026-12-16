import { prefetchRouteData } from '../api/client';

export const routeLoaders = {
  login: () => import('../pages/LoginPage').then((m) => ({ default: m.LoginPage })),
  dashboard: () => import('../pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
  instructions: () =>
    import('../pages/AssessmentInstructionsPage').then((m) => ({
      default: m.AssessmentInstructionsPage,
    })),
  session: () =>
    import('../pages/AssessmentSessionPage').then((m) => ({
      default: m.AssessmentSessionPage,
    })),
  reportDetail: () =>
    import('../pages/ReportPreviewPage').then((m) => ({ default: m.ReportPreviewPage })),
  history: () => import('../pages/HistoryPage').then((m) => ({ default: m.HistoryPage })),
  profile: () => import('../pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
  system: () =>
    import('../pages/SystemReadinessPage').then((m) => ({ default: m.SystemReadinessPage })),
  developer: () =>
    import('../pages/DeveloperPage').then((m) => ({ default: m.DeveloperPage })),
};

export function preloadRoute(path: string): void {
  if (path === '/dashboard') {
    void routeLoaders.dashboard();
  } else if (path === '/assessment/instructions') {
    void routeLoaders.instructions();
  } else if (path === '/assessment/session') {
    void routeLoaders.session();
  } else if (path.startsWith('/reports/')) {
    void routeLoaders.reportDetail();
  } else if (path === '/history') {
    void routeLoaders.history();
  } else if (path === '/profile') {
    void routeLoaders.profile();
  } else if (path === '/system') {
    void routeLoaders.system();
  } else if (path === '/developer') {
    void routeLoaders.developer();
  } else if (path === '/login') {
    void routeLoaders.login();
  }

  prefetchRouteData(path);
}
