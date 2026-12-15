import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  fetchCurrentSession,
  fetchDashboard,
  invalidateApiCache,
  login as apiLogin,
  logout as apiLogout,
} from '../api/client';
import type { AuthStudentDto, AuthUserDto } from '../types/api';

const AUTH_CACHE_KEY = 'mockmate_auth_cache_v1';

interface CachedAuth {
  user: AuthUserDto;
  student: AuthStudentDto;
}

function readCachedAuth(): CachedAuth | null {
  try {
    const raw = sessionStorage.getItem(AUTH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedAuth>;
    if (parsed?.user?.id && parsed?.student?.id) {
      return parsed as CachedAuth;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedAuth(auth: CachedAuth | null): void {
  try {
    if (!auth) {
      sessionStorage.removeItem(AUTH_CACHE_KEY);
      return;
    }
    sessionStorage.setItem(AUTH_CACHE_KEY, JSON.stringify(auth));
  } catch {
    // ignore storage errors
  }
}

interface AuthContextValue {
  user: AuthUserDto | null;
  student: AuthStudentDto | null;
  loading: boolean;
  login: (bridgeonId: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  clearLocalSession: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [initialCache] = useState<CachedAuth | null>(() => readCachedAuth());
  const [user, setUser] = useState<AuthUserDto | null>(initialCache?.user ?? null);
  const [student, setStudent] = useState<AuthStudentDto | null>(initialCache?.student ?? null);
  // Only block rendering while checking session if no cached auth state exists
  const [loading, setLoading] = useState(!initialCache);

  const clearLocalSession = useCallback(() => {
    setUser(null);
    setStudent(null);
    writeCachedAuth(null);
    invalidateApiCache();
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const data = await fetchCurrentSession();
      setUser(data.user);
      setStudent(data.student);
      writeCachedAuth({ user: data.user, student: data.student });
    } catch {
      clearLocalSession();
    } finally {
      setLoading(false);
    }
  }, [clearLocalSession]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(async (bridgeonId: string, password: string) => {
    const data = await apiLogin(bridgeonId, password);
    setUser(data.user);
    setStudent(data.student);
    writeCachedAuth({ user: data.user, student: data.student });
    // Warm dashboard immediately while router transitions
    void fetchDashboard().catch(() => undefined);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } finally {
      clearLocalSession();
    }
  }, [clearLocalSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        student,
        loading,
        login,
        logout,
        refreshSession,
        clearLocalSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
