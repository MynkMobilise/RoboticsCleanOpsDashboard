// Who is signed in. The session profile is kept in localStorage ("Keep me signed in")
// or sessionStorage (closes with the tab). Real auth lives in the backend's cookie.

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { authApi } from './authApi.js';

const KEY = 'cleanops.session';
const Ctx = createContext(null);

function readSession() {
  try { return JSON.parse(localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || 'null'); } catch { return null; }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession);

  const start = useCallback((s, remember) => {
    (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(s));
    setSession(s);
    return s;
  }, []);

  const value = useMemo(() => ({
    session,
    loginTenant: async ({ remember, ...b }) => start(await authApi.tenantLogin(b), remember),
    loginAdmin: async ({ remember, ...b }) => start(await authApi.adminLogin(b), remember),
    signupTenant: (b) => authApi.tenantSignup(b),
    logout: async () => {
      try { await authApi.logout(); } finally {
        localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); setSession(null);
      }
    },
  }), [session, start]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

/** Sends signed-out visitors to the login page, remembering where they were going. */
export function RequireAuth({ children }) {
  const { session } = useAuth();
  const loc = useLocation();
  if (!session) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return children;
}
