// Auth calls. Same two modes as api/client.js (VITE_API_MODE):
//   mock (default): accounts live in this browser's localStorage, no server needed.
//   http:           the Express backend, see docs/api-contract.md ("Auth").
// The backend is expected to set an httpOnly session cookie; the UI keeps only the profile it gets back.

import { load, tx } from '../mock/db.js';

const MODE = import.meta.env.VITE_API_MODE || 'mock';
const BASE = import.meta.env.VITE_API_BASE || '/api';

/** Error with the HTTP status, so callers can tell "signed out" (401) from "server down" (no status). */
export class AuthError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function call(method, path, body) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method, credentials: 'include',
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new AuthError('Cannot reach the server. Check your connection and try again.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = res.status >= 500 || (res.status === 404 && !data.message) ? 'The server is not available right now. Try again in a minute.' : data.message;
    throw new AuthError(msg || `Request failed (${res.status})`, res.status);
  }
  return data;
}
const post = (path, body) => call('POST', path, body);

// ---- mock backend -------------------------------------------------------
// Uses the same browser store as the super admin pages (mock/db.js), so tenants and users
// created there can sign in. Unknown emails still get the demo tenant, to keep sample mode open.
const wait = (ms = 650) => new Promise((r) => setTimeout(r, ms));

function nameFromEmail(email) {
  return email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const session = (u, t) => ({ role: u.role === 'SUPER_ADMIN' ? 'superadmin' : 'tenant', user: { id: u.id, name: u.name, email: u.email, role: u.role }, tenant: t ? { id: t.id, name: t.name, code: t.code } : null });

function mockLogin(email, password, superAdmin) {
  if (password.length < 8) throw new Error('Email or password is incorrect.');
  return tx((d, { now }) => {
    const u = d.users.find((x) => x.email === email);
    if (!u) {
      if (superAdmin) return session({ id: 0, name: nameFromEmail(email), email, role: 'SUPER_ADMIN' }, null);
      return session({ id: 0, name: nameFromEmail(email), email, role: 'TENANT_USER' }, d.tenants.find((t) => t.code === 'demo') || d.tenants[0]);
    }
    if (!u.hasPassword) throw new Error('Your account is not set up yet. Use the link in your invite email, or ask your admin to resend it.');
    if ((u.role === 'SUPER_ADMIN') !== superAdmin) throw new Error(superAdmin ? 'This is not a super admin account. Use tenant sign in.' : 'Super admins sign in at /admin/login.');
    const t = d.tenants.find((x) => x.id === u.tenantId) || null;
    if (u.status !== 'ACTIVE') throw new Error('Your account is deactivated. Contact your organisation admin.');
    if (t && t.status !== 'ACTIVE') throw new Error('Your organisation’s access is suspended. Contact Mobilise support.');
    u.lastLoginAt = now;
    return session(u, t);
  });
}

const mock = {
  async tenantLogin({ email, password }) { await wait(); return mockLogin(email, password, false); },
  async adminLogin({ email, password }) { await wait(); return mockLogin(email, password, true); },
  async tenantSignup({ orgName, workspace, fleetSize, name, email, phone }) {
    await wait(900);
    return tx((d, { now, nextId }) => {
      if (d.tenants.some((t) => t.code === workspace)) throw new Error(`The workspace ID "${workspace}" is taken. Try another.`);
      if (d.users.some((u) => u.email === email)) throw new Error('An account with this email already exists. Sign in instead.');
      const t = { id: nextId('tenant'), name: orgName, code: workspace, contactEmail: email, contactPhone: phone || null, address: null, city: null,
        fleetSize: fleetSize || null, status: 'ACTIVE', createdById: null, createdAt: now, updatedAt: now };
      d.tenants.push(t);
      d.users.push({ id: nextId('user'), tenantId: t.id, name, email, phone: phone || null, role: 'TENANT_ADMIN', status: 'ACTIVE', hasPassword: true, lastLoginAt: null, createdAt: now, updatedAt: now });
      return { tenant: { id: t.id, name: t.name, code: t.code } };
    });
  },
  async logout() {},
  /** Mock sessions live only in the browser, so the stored profile is the truth. */
  async me() { throw new AuthError('No server in sample mode.', 0); },
  async forgotPassword() {
    await wait();
    return { message: 'If an account exists for this email, a reset link is on its way.' };
  },
  async tokenInfo({ token }) {
    await wait(300);
    const d = load();
    const t = d.tokens.find((x) => x.token === token && !x.usedAt && x.expiresAt > new Date().toISOString());
    const u = t && d.users.find((x) => x.id === t.userId);
    if (!u) throw new Error(BAD_LINK);
    const ten = d.tenants.find((x) => x.id === u.tenantId);
    return { purpose: t.purpose, name: u.name, email: u.email, tenant: ten?.name || null, role: u.role === 'SUPER_ADMIN' ? 'superadmin' : 'tenant' };
  },
  async setPassword({ token, password }) {
    await wait();
    if (password.length < 8) throw new Error('Use at least 8 characters.');
    return tx((d, { now }) => {
      const t = d.tokens.find((x) => x.token === token && !x.usedAt && x.expiresAt > now);
      const u = t && d.users.find((x) => x.id === t.userId);
      if (!u) throw new Error(BAD_LINK);
      d.tokens.forEach((x) => { if (x.userId === u.id && !x.usedAt) x.usedAt = now; });
      u.hasPassword = true;
      return { email: u.email, role: u.role === 'SUPER_ADMIN' ? 'superadmin' : 'tenant' };
    });
  },
};

const BAD_LINK = 'This link is invalid or has expired. Ask your admin for a new invite, or use “Forgot password” again.';

const http = {
  tenantLogin: (b) => post('/auth/tenant/login', b),
  adminLogin: (b) => post('/auth/admin/login', b),
  tenantSignup: (b) => post('/auth/tenant/signup', b),
  logout: () => post('/auth/logout', {}),
  me: () => call('GET', '/auth/me'),
  forgotPassword: (b) => post('/auth/password/forgot', b),
  tokenInfo: (b) => post('/auth/password/token', b),
  setPassword: (b) => post('/auth/password/set', b),
};

export const authApi = MODE === 'http' ? http : mock;
export const authMode = MODE;
