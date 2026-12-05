import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api, clearTabToken, getTabToken } from './api';

const AuthContext = createContext(null);

function portalFromPath(pathname = '') {
  if (pathname.startsWith('/me')) return 'me';
  if (pathname.startsWith('/client')) return 'client';
  if (pathname.startsWith('/hr')) return 'hr';
  return 'hr';
}

export function AuthProvider({ children }) {
  const location = useLocation();
  const portal = portalFromPath(location.pathname);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    // New tab with no sessionStorage token stays logged out (cookie alone must not auto-enter).
    if (!getTabToken(portal)) {
      setUser(null);
      setLoading(false);
      return () => {
        live = false;
      };
    }
    api.me()
      .then((session) => {
        if (live) setUser(session?.portal === portal ? session : null);
      })
      .catch(() => {
        if (live) {
          clearTabToken(portal);
          setUser(null);
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [portal]);

  const value = useMemo(() => ({
    user,
    loading,
    async signIn(email, password, nextPortal) {
      const session = await api.login(email, password, nextPortal);
      setUser(session);
      return session;
    },
    async register(body) {
      const session = await api.register(body);
      setUser(session);
      return session;
    },
    async signOut() {
      await api.logout();
      setUser(null);
    },
  }), [user, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
