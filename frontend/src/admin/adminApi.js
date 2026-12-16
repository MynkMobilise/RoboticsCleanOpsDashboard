// Super admin: tenants and each tenant's users. Same two modes as the rest of the app:
//   mock (default): browser store in mock/db.js
//   http:           /api/admin/tenants on the Express backend (docs/api-contract.md, "Super admin")
// Errors are thrown as ApiError { status, message, fields } so forms can mark the right input.

import { ApiError, load, mockAccessLink, tx, wait } from '../mock/db.js';

const MODE = import.meta.env.VITE_API_MODE || 'mock';
const BASE = import.meta.env.VITE_API_BASE || '/api';

async function req(method, path, body) {
  const res = await fetch(BASE + path, {
    method, credentials: 'include',
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.message || `Request failed (${res.status})`, data.fields);
  return data;
}

const http = {
  listTenants: ({ q = '', status = '' } = {}) => req('GET', `/admin/tenants?${new URLSearchParams({ q, status })}`),
  createTenant: (b) => req('POST', '/admin/tenants', b),
  getTenant: (id) => req('GET', `/admin/tenants/${id}`),
  updateTenant: (id, b) => req('PATCH', `/admin/tenants/${id}`, b),
  addUser: (tenantId, b) => req('POST', `/admin/tenants/${tenantId}/users`, b),
  updateUser: (tenantId, userId, b) => req('PATCH', `/admin/tenants/${tenantId}/users/${userId}`, b),
  emailLink: (tenantId, userId) => req('POST', `/admin/tenants/${tenantId}/users/${userId}/email-link`, {}),
  listEmails: (tenantId) => req('GET', `/admin/tenants/${tenantId}/emails`),
};

// ---- mock: mirrors backend/src/routes/adminTenants.js ----------------------
const pub = ({ password, ...u }) => u; // eslint-disable-line no-unused-vars
const byRoleThenName = (a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'TENANT_ADMIN' ? -1 : 1);
const clean = (v) => (typeof v === 'string' ? v.trim() || null : v ?? null);

function view(d, t) {
  const users = d.users.filter((u) => u.tenantId === t.id);
  const by = d.users.find((u) => u.id === t.createdById);
  return {
    ...t, createdBy: by ? { id: by.id, name: by.name } : null,
    userCount: users.length, activeUserCount: users.filter((u) => u.status === 'ACTIVE').length,
    pendingInvites: users.filter((u) => !u.hasPassword).length,
    admins: users.filter((u) => u.role === 'TENANT_ADMIN').map(({ id, name, email, status }) => ({ id, name, email, status })),
  };
}
const detail = (d, t) => ({ tenant: view(d, t), users: d.users.filter((u) => u.tenantId === t.id).map(pub).sort(byRoleThenName) });

function findTenant(d, id) {
  const t = d.tenants.find((x) => x.id === Number(id));
  if (!t) throw new ApiError(404, 'Tenant not found.');
  return t;
}
function emailFree(d, email, exceptId) {
  if (d.users.some((u) => u.email === email && u.id !== exceptId)) throw new ApiError(409, 'A user with this email already exists.', { email: 'Already in use.' });
}
function freeCode(d, name) {
  const base = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28).replace(/-+$/, '') || 'tenant').padEnd(3, '0');
  for (let i = 1; ; i += 1) { const c = i === 1 ? base : `${base}-${i}`; if (!d.tenants.some((t) => t.code === c)) return c; }
}
const meId = () => { try { return JSON.parse(localStorage.getItem('cleanops.session') || sessionStorage.getItem('cleanops.session')).user.id || null; } catch { return null; } };

const mock = {
  async listTenants({ q = '', status = '' } = {}) {
    await wait(300);
    const d = load();
    const s = q.trim().toLowerCase();
    const rows = d.tenants
      .filter((t) => !status || t.status === status)
      .filter((t) => !s || [t.name, t.code, t.contactEmail, t.city].some((v) => (v || '').toLowerCase().includes(s)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const active = d.tenants.filter((t) => t.status === 'ACTIVE').length;
    return {
      tenants: rows.map((t) => view(d, t)),
      summary: { total: d.tenants.length, active, suspended: d.tenants.length - active, users: d.users.filter((u) => u.tenantId).length },
    };
  },
  async createTenant(b) {
    await wait();
    return tx((d, { now, nextId }) => {
      if (b.code && d.tenants.some((t) => t.code === b.code)) throw new ApiError(409, 'This workspace ID is already taken.', { code: 'Already taken.' });
      if (b.admin.sendInvite === false && !b.admin.password) throw new ApiError(400, 'Set a temporary password or send an invite email.', { 'admin.password': 'Required.' });
      emailFree(d, b.admin.email);
      const t = { id: nextId('tenant'), name: b.name.trim(), code: b.code || freeCode(d, b.name), contactEmail: clean(b.contactEmail) || b.admin.email,
        contactPhone: clean(b.contactPhone) || clean(b.admin.phone), address: clean(b.address), city: clean(b.city), fleetSize: clean(b.fleetSize),
        status: 'ACTIVE', createdById: meId(), createdAt: now, updatedAt: now };
      d.tenants.push(t);
      const u = { id: nextId('user'), tenantId: t.id, name: b.admin.name.trim(), email: b.admin.email, phone: clean(b.admin.phone),
        role: 'TENANT_ADMIN', status: 'ACTIVE', hasPassword: !!b.admin.password, lastLoginAt: null, createdAt: now, updatedAt: now };
      d.users.push(u);
      const invite = b.admin.sendInvite !== false ? mockAccessLink(d, u, t.name, now, nextId) : null;
      return { ...detail(d, t), invite };
    });
  },
  async getTenant(id) { await wait(250); const d = load(); return detail(d, findTenant(d, id)); },
  async updateTenant(id, b) {
    await wait();
    return tx((d, { now }) => {
      const t = findTenant(d, id);
      if (b.code && d.tenants.some((x) => x.code === b.code && x.id !== t.id)) throw new ApiError(409, 'This workspace ID is already taken.', { code: 'Already taken.' });
      for (const [k, v] of Object.entries(b)) if (v !== undefined) t[k] = clean(v);
      t.updatedAt = now;
      return detail(d, t);
    });
  },
  async addUser(tenantId, b) {
    await wait();
    return tx((d, { now, nextId }) => {
      const t = findTenant(d, tenantId);
      emailFree(d, b.email);
      const u = { id: nextId('user'), tenantId: t.id, name: b.name.trim(), email: b.email, phone: clean(b.phone), role: b.role || 'TENANT_USER',
        status: 'ACTIVE', hasPassword: !!b.password, lastLoginAt: null, createdAt: now, updatedAt: now };
      d.users.push(u);
      const invite = b.sendInvite !== false ? mockAccessLink(d, u, t.name, now, nextId) : null;
      return { user: u, invite };
    });
  },
  async emailLink(tenantId, userId) {
    await wait();
    return tx((d, { now, nextId }) => {
      const u = d.users.find((x) => x.id === Number(userId) && x.tenantId === Number(tenantId));
      if (!u) throw new ApiError(404, 'User not found in this tenant.');
      if (u.status !== 'ACTIVE') throw new ApiError(409, 'This user is deactivated. Activate them first.');
      return { invite: mockAccessLink(d, u, findTenant(d, tenantId).name, now, nextId) };
    });
  },
  async listEmails(tenantId) {
    await wait(200);
    return { emails: load().emails.filter((e) => e.tenantId === Number(tenantId)).sort((a, b) => b.id - a.id).slice(0, 50) };
  },
  async updateUser(tenantId, userId, { password, ...b }) {
    await wait(350);
    return tx((d, { now }) => {
      const u = d.users.find((x) => x.id === Number(userId) && x.tenantId === Number(tenantId));
      if (!u) throw new ApiError(404, 'User not found in this tenant.');
      if (b.email) emailFree(d, b.email, u.id);
      const was = u.role === 'TENANT_ADMIN' && u.status === 'ACTIVE';
      const stays = (b.role ?? u.role) === 'TENANT_ADMIN' && (b.status ?? u.status) === 'ACTIVE';
      if (was && !stays && !d.users.some((x) => x.tenantId === u.tenantId && x.id !== u.id && x.role === 'TENANT_ADMIN' && x.status === 'ACTIVE')) {
        throw new ApiError(409, 'Every tenant needs at least one active tenant admin. Make another user admin first.');
      }
      for (const [k, v] of Object.entries(b)) if (v !== undefined) u[k] = clean(v);
      if (password) u.hasPassword = true;
      u.updatedAt = now;
      return { user: u };
    });
  },
};

export const adminApi = MODE === 'http' ? http : mock;
