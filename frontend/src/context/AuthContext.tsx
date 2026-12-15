import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  ApiError,
  fetchCurrentSession,
  login as apiLogin,
  logout as apiLogout,
} from '../api/client';
import type { AuthStudentDto, AuthUserDto } from '../types/api';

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
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [student, setStudent] = useState<AuthStudentDto | null>(null);
  const [loading, setLoading] = useState(true);

  const clearLocalSession = useCallback(() => {
    setUser(null);
    setStudent(null);
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const data = await fetchCurrentSession();
      setUser(data.user);
      setStudent(data.student);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearLocalSession();
      } else {
        clearLocalSession();
      }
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
