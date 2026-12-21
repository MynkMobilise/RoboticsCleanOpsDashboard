// Who is signed in. The real session is the backend's httpOnly cookie; the browser keeps only the
// profile it got back, in localStorage ("Keep me signed in") or sessionStorage (closes with the tab).
// In http mode the profile is checked against GET /api/auth/me on load, and any 401 from the API
// signs the user out, so an expired or revoked session never leaves a half-working screen.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { authApi, authMode } from './authApi.js';
import { onUnauthorized } from '../api/session.js';

const KEY = 'cleanops.session';
const Ctx = createContext(null);

function readSession() {
  try { return JSON.parse(localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || 'null'); } catch { return null; }
}
function store(s) {
  const remember = !!localStorage.getItem(KEY) || !sessionStorage.getItem(KEY);
  (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(s));
}
function clearStore() { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); }

const loginPathFor = (role, pathname = '') => (role === 'superadmin' || pathname.startsWith('/admin') ? '/admin/login' : '/login');

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession);
  const [checking, setChecking] = useState(() => authMode === 'http' && !!readSession());
  const nav = useNavigate();

  const start = useCallback((s, remember) => {
    clearStore();
    (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(s));
    setSession(s);
    return s;
  }, []);

  /** Local sign-out, then the right login page with a note. */
  const endSession = useCallback((notice, role, from) => {
    clearStore();
    setSession(null);
    nav(loginPathFor(role, window.location.pathname), { replace: true, state: { notice, ...(from ? { from } : {}) } });
  }, [nav]);

  // Confirm the stored profile with the server once per page load (http mode).
  useEffect(() => {
    if (!checking) return;
    authApi.me().then(
      (s) => { store(s); setSession(s); },
      (e) => { if (e.status === 401) { clearStore(); setSession(null); } }, // server down: keep the profile; calls will show their own errors
    ).finally(() => setChecking(false));
  }, [checking]);

  // Any API call that comes back 401 means the cookie expired or was revoked.
  useEffect(() => onUnauthorized(() => {
    if (!readSession()) return;
    const role = readSession()?.role;
    endSession('Your session has expired. Please sign in again.', role, window.location.pathname);
  }), [endSession]);

  // Signing out in one tab signs out the others.
  useEffect(() => {
    const h = (e) => { if (e.key === KEY && !e.newValue && !sessionStorage.getItem(KEY)) setSession(null); };
    addEventListener('storage', h);
    return () => removeEventListener('storage', h);
  }, []);

  const value = useMemo(() => ({
    session,
    loginTenant: async ({ remember, ...b }) => start(await authApi.tenantLogin(b), remember),
    loginAdmin: async ({ remember, ...b }) => start(await authApi.adminLogin(b), remember),
    signupTenant: (b) => authApi.tenantSignup(b),
    /** After single sign-on the backend has already set the session cookie; load the profile it belongs to. */
    completeSso: async () => start(await authApi.me(), true),
    /** Keeps the stored profile in step after the user edits their own name. */
    refreshSession: (s) => { store(s); setSession(s); },
    logout: async () => {
      const role = session?.role;
      try { await authApi.logout(); } catch { /* the cookie is cleared server-side when reachable; sign out locally either way */ }
      endSession('You have signed out.', role);
    },
  }), [session, start, endSession]);

  if (checking) return <div className="boot"><p>Checking your session…</p></div>;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

/** Where a signed-in user lands: the super admin console or the tenant's fleet dashboard. */
export const homeFor = (s) => (s?.role === 'superadmin' ? '/admin/overview' : '/overview');

/** Sends signed-out visitors to the login page, remembering where they were going. */
export function RequireAuth({ children }) {
  const { session } = useAuth();
  const loc = useLocation();
  if (!session) return <Navigate to={loginPathFor(null, loc.pathname)} replace state={{ from: loc.pathname, ...(loc.state || {}) }} />;
  return children;
}
