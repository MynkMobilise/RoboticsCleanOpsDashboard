// Auth calls. Same two modes as api/client.js (VITE_API_MODE):
//   mock (default): accounts live in this browser's localStorage, no server needed.
//   http:           the Express backend, see docs/api-contract.md ("Auth").
// The backend is expected to set an httpOnly session cookie; the UI keeps only the profile it gets back.

const MODE = import.meta.env.VITE_API_MODE || 'mock';
const BASE = import.meta.env.VITE_API_BASE || '/api';
const TENANTS_KEY = 'cleanops.mock.tenants';

async function post(path, body) {
  const res = await fetch(BASE + path, {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

// ---- mock backend -------------------------------------------------------
const wait = (ms = 650) => new Promise((r) => setTimeout(r, ms));
const DEMO_TENANT = { id: 'demo', name: 'Demo Facilities Pvt Ltd', admin: { name: 'Demo Manager', email: 'manager@demo.test' } };

function mockTenants() {
  try { return { demo: DEMO_TENANT, ...JSON.parse(localStorage.getItem(TENANTS_KEY) || '{}') }; } catch { return { demo: DEMO_TENANT }; }
}

function nameFromEmail(email) {
  return email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const mock = {
  async tenantLogin({ email, password }) {
    await wait();
    if (password.length < 8) throw new Error('Email or password is incorrect.');
    // The backend finds the tenant from the user's email. Here: a tenant whose admin signed up
    // with this email, otherwise the demo tenant.
    const t = Object.values(mockTenants()).find((x) => x.admin.email === email) || DEMO_TENANT;
    const name = t.admin.email === email ? t.admin.name : nameFromEmail(email);
    return { role: 'tenant', user: { name, email }, tenant: { id: t.id, name: t.name } };
  },
  async adminLogin({ email, password }) {
    await wait();
    if (password.length < 8) throw new Error('Email or password is incorrect.');
    return { role: 'superadmin', user: { name: nameFromEmail(email), email }, tenant: null };
  },
  async tenantSignup({ orgName, workspace, name, email }) {
    await wait(900);
    const all = mockTenants();
    if (all[workspace]) throw new Error(`The workspace ID "${workspace}" is taken. Try another.`);
    if (Object.values(all).some((t) => t.admin.email === email)) throw new Error('An account with this email already exists. Sign in instead.');
    const saved = JSON.parse(localStorage.getItem(TENANTS_KEY) || '{}');
    saved[workspace] = { id: workspace, name: orgName, admin: { name, email } };
    localStorage.setItem(TENANTS_KEY, JSON.stringify(saved));
    return { tenant: { id: workspace, name: orgName } };
  },
  async logout() {},
};

const http = {
  tenantLogin: (b) => post('/auth/tenant/login', b),
  adminLogin: (b) => post('/auth/admin/login', b),
  tenantSignup: (b) => post('/auth/tenant/signup', b),
  logout: () => post('/auth/logout', {}),
};

export const authApi = MODE === 'http' ? http : mock;
export const authMode = MODE;
