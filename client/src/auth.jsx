import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    api.me()
      .then((session) => {
        if (live) setUser(session);
      })
      .catch(() => {
        if (live) setUser(null);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    async signIn(email, password, portal) {
      const session = await api.login(email, password, portal);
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
