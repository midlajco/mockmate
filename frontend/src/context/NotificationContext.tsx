import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, Bell, CheckCircle2, Clock, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchDashboard } from '../api/client';
import type { DashboardResponse, ReportDetailResponse } from '../types/api';
import {
  playNotificationSound,
  registerAudioUnlock,
  type NotificationSoundKind,
} from '../utils/notificationSound';
import { useAuth } from './AuthContext';

export interface AppNotification {
  id: string;
  kind: NotificationSoundKind;
  badgeLabel: string;
  title: string;
  message: string;
  createdAt: string;
  href?: string;
}

interface ToastItem extends AppNotification {
  toastKey: string;
}

interface NotificationContextValue {
  notifications: AppNotification[];
  unreadCount: number;
  readIds: Set<string>;
  soundEnabled: boolean;
  toggleSound: () => void;
  markAsRead: (id: string) => void;
  markAllRead: () => void;
  syncFromDashboard: (data: DashboardResponse) => void;
  announceReport: (report: ReportDetailResponse['report']) => void;
  triggerNotification: (item: Omit<AppNotification, 'createdAt'> & { createdAt?: string }) => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

const SOUND_PREF_KEY = 'mockmate_notif_sound_v1';

function getReadStorageKey(studentId: string): string {
  return `mockmate_notif_read_${studentId}_v1`;
}

function getAnnouncedStorageKey(studentId: string): string {
  return `mockmate_notif_announced_${studentId}_v1`;
}

function readIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === 'string'));
    }
  } catch {
    // ignore
  }
  return new Set();
}

function writeIdSet(key: string, set: Set<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

function buildNotificationsFromDashboard(data: DashboardResponse): AppNotification[] {
  const items: AppNotification[] = [];

  // 1. All PASS & FAIL assessment reports (newest first)
  for (const r of data.previousReports) {
    const isPass = r.preliminaryResult === 'PASS';
    items.push({
      id: `report:${r.id}`,
      kind: isPass ? 'pass' : 'fail',
      badgeLabel: r.preliminaryResult,
      title: `${r.sprintTitle} — ${isPass ? 'Preliminary Pass' : 'Preliminary Fail'}`,
      message: `Cycle C${r.cycleNumber}, Attempt ${r.attemptNumber}. ${r.overallSummary}`,
      createdAt: r.createdAt,
      href: `/reports/${r.id}`,
    });
  }

  // Fallback if latestMockMateResult isn't in previousReports
  if (
    data.latestMockMateResult &&
    !data.previousReports.some((r) => r.id === data.latestMockMateResult?.reportId)
  ) {
    const latest = data.latestMockMateResult;
    const isPass = latest.preliminaryResult === 'PASS';
    items.push({
      id: `report:${latest.reportId}`,
      kind: isPass ? 'pass' : 'fail',
      badgeLabel: latest.preliminaryResult,
      title: `${data.currentSprint.title} — ${isPass ? 'Preliminary Pass' : 'Preliminary Fail'}`,
      message: `Cycle C${latest.cycleNumber}, Attempt ${latest.attemptNumber} evaluation completed.`,
      createdAt: latest.createdAt,
      href: `/reports/${latest.reportId}`,
    });
  }

  // 2. Mentor Review status notification
  if (data.student.mentorReviewStatus !== 'not_started') {
    const status = data.student.mentorReviewStatus;
    const kind: NotificationSoundKind =
      status === 'passed' ? 'pass' : status === 'failed' ? 'fail' : 'info';
    items.push({
      id: `mentor:${data.currentSprint.id}:${status}`,
      kind,
      badgeLabel:
        status === 'passed' ? 'MENTOR PASS' : status === 'failed' ? 'MENTOR FAIL' : 'PENDING',
      title:
        status === 'passed'
          ? 'Mentor Review Passed'
          : status === 'failed'
            ? 'Mentor Review Requires Retake'
            : 'Mentor Review Pending',
      message: data.assessmentAccess.eligibilityReason,
      createdAt: data.student.mentorReviewUpdatedAt ?? new Date().toISOString(),
      href: '/profile',
    });
  }

  // 3. Cooldown / Active assessment reminder
  if (data.student.attemptUnlockAt && new Date(data.student.attemptUnlockAt) > new Date()) {
    items.push({
      id: `cooldown:${data.student.attemptUnlockAt}`,
      kind: 'warn',
      badgeLabel: 'COOLDOWN',
      title: '24-Hour Revision Window Active',
      message: `Next attempt unlocks at ${new Date(data.student.attemptUnlockAt).toLocaleString()}.`,
      createdAt: data.student.attemptUnlockAt,
      href: '/dashboard',
    });
  } else if (data.assessmentAccess.activeAssessment) {
    const active = data.assessmentAccess.activeAssessment;
    items.push({
      id: `active:${active.id}:${active.stage}`,
      kind: 'info',
      badgeLabel: 'IN PROGRESS',
      title: `Active ${active.stage.toUpperCase()} Assessment`,
      message: `Cycle C${active.cycleNumber}, Attempt ${active.attemptNumber} is autosaved and ready to resume.`,
      createdAt: active.lastSavedAt,
      href: '/assessment/session',
    });
  }

  items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return items;
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { student } = useAuth();
  const studentId = student?.id ?? null;

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SOUND_PREF_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const announcedIdsRef = useRef<Set<string>>(new Set());
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  useEffect(() => {
    registerAudioUnlock();
  }, []);

  useEffect(() => {
    if (!studentId) {
      setNotifications([]);
      setReadIds(new Set());
      setToasts([]);
      announcedIdsRef.current = new Set();
      return;
    }
    setReadIds(readIdSet(getReadStorageKey(studentId)));
    announcedIdsRef.current = readIdSet(getAnnouncedStorageKey(studentId));
  }, [studentId]);

  const dismissToast = useCallback((toastKey: string) => {
    setToasts((prev) => prev.filter((t) => t.toastKey !== toastKey));
  }, []);

  const showToastWithSound = useCallback(
    (item: AppNotification) => {
      const toastKey = `${item.id}:${Date.now()}`;
      setToasts((prev) => [{ ...item, toastKey }, ...prev].slice(0, 3));

      if (soundEnabledRef.current) {
        playNotificationSound(item.kind);
      }

      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.toastKey !== toastKey));
      }, 6500);
    },
    []
  );

  const markAsRead = useCallback(
    (id: string) => {
      setReadIds((prev) => {
        const next = new Set(prev);
        next.add(id);
        if (studentId) {
          writeIdSet(getReadStorageKey(studentId), next);
        }
        return next;
      });
    },
    [studentId]
  );

  const markAllRead = useCallback(() => {
    setReadIds(() => {
      const next = new Set(notifications.map((n) => n.id));
      if (studentId) {
        writeIdSet(getReadStorageKey(studentId), next);
      }
      return next;
    });
  }, [notifications, studentId]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_PREF_KEY, String(next));
      } catch {
        // ignore
      }
      if (next) {
        playNotificationSound('info');
      }
      return next;
    });
  }, []);

  const syncFromDashboard = useCallback(
    (data: DashboardResponse) => {
      const built = buildNotificationsFromDashboard(data);
      setNotifications(built);

      if (!studentId) return;

      // Pop up any newly discovered PASS/FAIL report or mentor verdict not yet announced
      const latestUnannounced = built.find(
        (n) =>
          (n.kind === 'pass' || n.kind === 'fail') &&
          !announcedIdsRef.current.has(n.id)
      );

      if (latestUnannounced) {
        // Mark all current PASS/FAIL items as announced so we don't spam historical ones one by one
        for (const n of built) {
          if (n.kind === 'pass' || n.kind === 'fail') {
            announcedIdsRef.current.add(n.id);
          }
        }
        writeIdSet(getAnnouncedStorageKey(studentId), announcedIdsRef.current);
        showToastWithSound(latestUnannounced);
      }
    },
    [showToastWithSound, studentId]
  );

  const announceReport = useCallback(
    (report: ReportDetailResponse['report']) => {
      const id = `report:${report.id}`;
      const isPass = report.preliminaryResult === 'PASS';
      const item: AppNotification = {
        id,
        kind: isPass ? 'pass' : 'fail',
        badgeLabel: report.preliminaryResult,
        title: `${report.sprintTitle} — ${isPass ? 'Preliminary Pass' : 'Preliminary Fail'}`,
        message: `Cycle C${report.cycleNumber}, Attempt ${report.attemptNumber}. ${report.overallSummary}`,
        createdAt: report.createdAt,
        href: `/reports/${report.id}`,
      };

      setNotifications((prev) => {
        if (prev.some((n) => n.id === id)) return prev;
        return [item, ...prev];
      });

      if (studentId && !announcedIdsRef.current.has(id)) {
        announcedIdsRef.current.add(id);
        writeIdSet(getAnnouncedStorageKey(studentId), announcedIdsRef.current);
        showToastWithSound(item);
      }
    },
    [showToastWithSound, studentId]
  );

  const triggerNotification = useCallback(
    (input: Omit<AppNotification, 'createdAt'> & { createdAt?: string }) => {
      const item: AppNotification = {
        ...input,
        createdAt: input.createdAt ?? new Date().toISOString(),
      };
      setNotifications((prev) => [item, ...prev.filter((n) => n.id !== item.id)]);
      showToastWithSound(item);
    },
    [showToastWithSound]
  );

  // Initial sync when student logs in
  useEffect(() => {
    if (!studentId) return;
    void fetchDashboard()
      .then((res) => syncFromDashboard(res))
      .catch(() => undefined);
  }, [studentId, syncFromDashboard]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !readIds.has(n.id)).length,
    [notifications, readIds]
  );

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        readIds,
        soundEnabled,
        toggleSound,
        markAsRead,
        markAllRead,
        syncFromDashboard,
        announceReport,
        triggerNotification,
      }}
    >
      {children}

      {/* Floating Editorial Toast Popup Stack */}
      {toasts.length > 0 && (
        <div className="toast-stack" role="region" aria-label="Notifications">
          {toasts.map((toast) => {
            const isPass = toast.kind === 'pass';
            const isFail = toast.kind === 'fail';
            const isWarn = toast.kind === 'warn';
            return (
              <div
                key={toast.toastKey}
                className={`toast-card toast-${toast.kind}`}
                role="status"
                aria-live="polite"
              >
                <div className="toast-icon">
                  {isPass ? (
                    <CheckCircle2 size={18} />
                  ) : isFail ? (
                    <AlertTriangle size={18} />
                  ) : isWarn ? (
                    <Clock size={18} />
                  ) : (
                    <Bell size={18} />
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                    <span
                      className={`pill ${
                        isPass ? 'ok' : isFail ? 'err' : isWarn ? 'warn' : 'info'
                      }`}
                      style={{ padding: '1px 7px', fontSize: '0.66rem', fontWeight: 700 }}
                    >
                      {toast.badgeLabel}
                    </span>
                    <strong style={{ fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                      {toast.title}
                    </strong>
                  </div>

                  <p
                    className="muted"
                    style={{
                      margin: 0,
                      fontSize: '0.79rem',
                      lineHeight: 1.45,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {toast.message}
                  </p>

                  {toast.href && (
                    <Link
                      to={toast.href}
                      onClick={() => {
                        markAsRead(toast.id);
                        dismissToast(toast.toastKey);
                      }}
                      style={{
                        display: 'inline-block',
                        marginTop: 6,
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        color: 'var(--cobalt)',
                      }}
                    >
                      Open details →
                    </Link>
                  )}
                </div>

                <button
                  type="button"
                  className="toast-close-btn"
                  onClick={() => dismissToast(toast.toastKey)}
                  aria-label="Dismiss notification"
                >
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside NotificationProvider');
  }
  return ctx;
}
