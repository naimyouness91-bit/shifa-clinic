import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api, { TOKEN_KEY, USER_KEY } from '../api/axios';
import { roleHome } from '../lib/roles';

const AuthContext = createContext(null);

function readStoredSession() {
  try {
    // Remembered sessions live in localStorage, tab sessions in sessionStorage.
    const token = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
    const rawUser =
      localStorage.getItem(USER_KEY) || sessionStorage.getItem(USER_KEY);
    return { token, user: rawUser ? JSON.parse(rawUser) : null };
  } catch {
    return { token: null, user: null };
  }
}

function clearBothStorages() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  } catch {
    // storage unavailable — nothing to clear
  }
}

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [initial] = useState(readStoredSession);
  const [token, setToken] = useState(initial.token);
  const [user, setUser] = useState(initial.user);
  const [loading, setLoading] = useState(true);

  // Session is restored from localStorage synchronously; mark ready once mounted.
  useEffect(() => {
    setLoading(false);
  }, []);

  // remember=true → localStorage (survives browser restart);
  // remember=false → sessionStorage (tab-scoped). The other storage is
  // always cleared so a stale token can never shadow the fresh session.
  const persist = useCallback((nextToken, nextUser, remember = true) => {
    clearBothStorages();
    if (nextToken) {
      const storage = remember ? localStorage : sessionStorage;
      try {
        storage.setItem(TOKEN_KEY, nextToken);
        if (nextUser) storage.setItem(USER_KEY, JSON.stringify(nextUser));
      } catch {
        // storage unavailable (private mode) — in-memory session still works
      }
    }
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  const logout = useCallback(() => {
    persist(null, null);
    navigate('/login', { replace: true });
  }, [navigate, persist]);

  // Axios 401s (expired/invalid token on protected pages) land here.
  useEffect(() => {
    const handler = () => {
      if (!location.pathname.startsWith('/login') && !location.pathname.startsWith('/register')) {
        // Flag (in addition to navigation state) so the login page can show
        // the "session expirée" banner even if ProtectedRoute's own redirect
        // wins the race and overwrites the navigation state.
        try {
          sessionStorage.setItem('shifa_session_expired', '1');
        } catch {
          // ignore storage failures — navigation state still carries the flag
        }
        navigate('/login', { replace: true, state: { from: location.pathname, expired: true } });
      }
      setToken(null);
      setUser(null);
    };
    window.addEventListener('shifa:unauthenticated', handler);
    return () => window.removeEventListener('shifa:unauthenticated', handler);
  }, [navigate, location.pathname]);

  const login = useCallback(
    async (email, password, remember = false) => {
      const { data } = await api.post('/auth/login', { email, password });
      const nextToken = data.data.token;
      const nextUser = data.data.user;
      persist(nextToken, nextUser, remember);
      return nextUser;
    },
    [persist]
  );

  const register = useCallback(async (payload) => {
    const { data } = await api.post('/auth/register', payload);
    return data.data.user;
  }, []);

  const value = useMemo(
    () => ({
      user,
      token,
      loading,
      isAuthenticated: Boolean(token && user),
      login,
      register,
      logout,
      homePath: roleHome(user?.role),
    }),
    [user, token, loading, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé à l'intérieur de AuthProvider.");
  return ctx;
}
