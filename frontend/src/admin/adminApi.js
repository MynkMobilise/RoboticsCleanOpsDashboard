// Super admin: tenants and each tenant's users. Same two modes as the rest of the app:
//   mock (default): browser store in mock/db.js
//   http:           /api/admin/tenants on the Express backend (docs/api-contract.md, "Super admin")
// Errors are thrown as ApiError { status, message, fields } so forms can mark the right input.

import { ApiError, load, mockAccessLink, tx, wait } from '../mock/db.js';

import { notifyUnauthorized } from '../api/session.js';
import { contractState } from '../domain/tenancy.js';
import { mockListAudit, withAudit } from '../mock/audit.js';

const MODE = import.meta.env.VITE_API_MODE || 'mock';
const BASE = import.meta.env.VITE_API_BASE || '/api';

async function req(method, path, body) {
  const res = await fetch(BASE + path, {
    method, credentials: 'include',
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) notifyUnauthorized(data.message);
  if (!res.ok) throw Object.assign(new ApiError(res.status, data.message || `Request failed (${res.status})`, data.fields), data.existing ? { existing: data.existing } : {});
  return data;
}

const http = {
  listTenants: ({ q = '', status = '', page = 1, pageSize = 25 } = {}) => req('GET', `/admin/tenants?${new URLSearchParams({ q, status, page, pageSize })}`),
  tenantOptions: () => req('GET', '/admin/tenants/options'),
  deleteTenant: (id, confirmCode) => req('DELETE', `/admin/tenants/${id}`, { confirmCode }),
  deleteUser: (tenantId, userId) => req('DELETE', `/admin/tenants/${tenantId}/users/${userId}`),
  createTenant: (b) => req('POST', '/admin/tenants', b),
  getTenant: (id) => req('GET', `/admin/tenants/${id}`),
  updateTenant: (id, b) => req('PATCH', `/admin/tenants/${id}`, b),
  addUser: (tenantId, b) => req('POST', `/admin/tenants/${tenantId}/users`, b),
  updateUser: (tenantId, userId, b) => req('PATCH', `/admin/tenants/${tenantId}/users/${userId}`, b),
  emailLink: (tenantId, userId) => req('POST', `/admin/tenants/${tenantId}/users/${userId}/email-link`, {}),
  listEmails: (tenantId) => req('GET', `/admin/tenants/${tenantId}/emails`),
  tenantRobots: (tenantId) => req('GET', `/admin/tenants/${tenantId}/robots`),
  listRobots: ({ q = '', status = '', tenant = '', page = 1, pageSize = 25 } = {}) => req('GET', `/admin/robots?${new URLSearchParams({ q, status, tenant, page, pageSize })}`),
  deleteRobot: (id) => req('DELETE', `/admin/robots/${id}`),
  getRobot: (id) => req('GET', `/admin/robots/${id}`),
  createRobot: (b) => req('POST', '/admin/robots', b),
  bulkRobots: (b) => req('POST', '/admin/robots/bulk', b),
  updateRobot: (id, b) => req('PATCH', `/admin/robots/${id}`, b),
  assignRobots: (robotIds, tenantId) => req('POST', '/admin/robots/assign', { robotIds, tenantId }),
  overview: () => req('GET', '/admin/overview'),
  mailStatus: () => req('GET', '/admin/mail'),
  mailCheck: () => req('POST', '/admin/mail/check', {}),
  mailTest: () => req('POST', '/admin/mail/test', {}),
  listContracts: ({ q = '', tenant = '', type = '', state = '', page = 1, pageSize = 25 } = {}) => req('GET', `/admin/contracts?${new URLSearchParams({ q, tenant, type, state, page, pageSize })}`),
  getContract: (id) => req('GET', `/admin/contracts/${id}`),
  createContract: (b) => req('POST', '/admin/contracts', b),
  updateContract: (id, b) => req('PATCH', `/admin/contracts/${id}`, b),
  deleteContract: (id) => req('DELETE', `/admin/contracts/${id}`),
  listSuperAdmins: () => req('GET', '/admin/users'),
  addSuperAdmin: (b) => req('POST', '/admin/users', b),
  updateSuperAdmin: (id, b) => req('PATCH', `/admin/users/${id}`, b),
  emailSuperAdminLink: (id) => req('POST', `/admin/users/${id}/email-link`, {}),
  deleteSuperAdmin: (id) => req('DELETE', `/admin/users/${id}`),
  listAudit: (f = {}) => req('GET', `/admin/audit?${new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null))}`),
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
    robotCount: (d.robots || []).filter((r) => r.tenantId === t.id).length,
    siteCount: (d.sites || []).filter((x) => x.tenantId === t.id).length,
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
  async listTenants({ q = '', status = '', page = 1, pageSize = 25 } = {}) {
    await wait(300);
    const d = load();
    const s = q.trim().toLowerCase();
    const rows = d.tenants
      .filter((t) => !status || t.status === status)
      .filter((t) => !s || [t.name, t.code, t.contactEmail, t.city].some((v) => (v || '').toLowerCase().includes(s)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const active = d.tenants.filter((t) => t.status === 'ACTIVE').length;
    return {
      tenants: rows.slice((page - 1) * pageSize, page * pageSize).map((t) => view(d, t)),
      page, pageSize, total: rows.length,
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

// ---- mock robot master: mirrors backend/src/routes/adminRobots.js -----------
export function robotView(d, r) {
  const t = d.tenants.find((x) => x.id === r.tenantId);
  const st = d.sites.find((x) => x.id === r.siteId);
  return { ...r, tenant: t ? { id: t.id, name: t.name, code: t.code } : null, site: st ? { id: st.id, name: st.name } : null };
}
export function logEvent(d, nextId, now, robotId, action, tenantId, siteId) {
  const by = meId();
  d.robotEvents.push({ id: nextId('event'), robotId, action, tenantId, siteId, byUserId: by, createdAt: now });
}
const SERIAL_RE = /^[A-Z0-9._/-]{3,64}$/;
function robotData(b) {
  const out = {};
  for (const k of ['name', 'manufacturer', 'model', 'keenonDeviceId', 'purchaseDate', 'warrantyUntil', 'notes', 'status']) if (b[k] !== undefined) out[k] = clean(b[k]);
  if (out.manufacturer === null) delete out.manufacturer;
  if (out.model === null) delete out.model;
  return out;
}
function checkSerial(d, serialNo, exceptId) {
  const s = serialNo.trim().toUpperCase();
  if (!SERIAL_RE.test(s)) throw new ApiError(400, 'serialNo: Use letters, digits, dots, dashes or slashes.', { serialNo: 'Use letters, digits, dots, dashes or slashes.' });
  if (d.robots.some((r) => r.serialNo === s && r.id !== exceptId)) throw new ApiError(409, 'A robot with this serial number is already in the robot master.', { serialNo: 'Already in the robot master.' });
  return s;
}

Object.assign(mock, {
  async tenantRobots(tenantId) {
    await wait(250);
    const d = load();
    return {
      robots: d.robots.filter((r) => r.tenantId === Number(tenantId)).map((r) => robotView(d, r)).sort((a, b) => a.serialNo.localeCompare(b.serialNo)),
      sites: d.sites.filter((x) => x.tenantId === Number(tenantId)).map((x) => ({ id: x.id, name: x.name, city: x.city, status: x.status, robotCount: d.robots.filter((r) => r.siteId === x.id).length })),
    };
  },
  async listRobots({ q = '', status = '', tenant = '', page = 1, pageSize = 25 } = {}) {
    await wait(300);
    const d = load();
    const s = q.trim().toLowerCase();
    const rows = d.robots
      .filter((r) => !status || r.status === status)
      .filter((r) => !tenant || (tenant === 'none' ? !r.tenantId : r.tenantId === Number(tenant)))
      .filter((r) => !s || [r.serialNo, r.name, r.keenonDeviceId, r.model].some((v) => (v || '').toLowerCase().includes(s)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
    const all = d.robots;
    return {
      robots: rows.slice((page - 1) * pageSize, page * pageSize).map((r) => robotView(d, r)),
      page, pageSize, total: rows.length,
      summary: { total: all.length, assigned: all.filter((r) => r.tenantId).length, unassigned: all.filter((r) => !r.tenantId && r.status !== 'RETIRED').length,
        maintenance: all.filter((r) => r.status === 'MAINTENANCE').length, retired: all.filter((r) => r.status === 'RETIRED').length },
    };
  },
  async getRobot(id) {
    await wait(250);
    const d = load();
    const r = d.robots.find((x) => x.id === Number(id));
    if (!r) throw new ApiError(404, 'Robot not found.');
    const name = (arr, i) => { const x = arr.find((y) => y.id === i); return x ? { id: x.id, name: x.name } : null; };
    return { robot: robotView(d, r), history: d.robotEvents.filter((e) => e.robotId === r.id).sort((a, b) => b.id - a.id)
      .map((e) => ({ ...e, tenant: name(d.tenants, e.tenantId), site: name(d.sites, e.siteId), byUser: name(d.users, e.byUserId) })) };
  },
  async createRobot(b) {
    await wait();
    return tx((d, { now, nextId }) => {
      const serialNo = checkSerial(d, b.serialNo || '');
      const tenantId = b.tenantId ? Number(b.tenantId) : null;
      if (tenantId) findTenant(d, tenantId);
      const r = { id: nextId('robot'), serialNo, name: null, manufacturer: 'Keenon', model: 'KLEENBOT C40', keenonDeviceId: null, purchaseDate: null, warrantyUntil: null,
        notes: null, status: 'ACTIVE', ...robotData(b), tenantId, siteId: null, assignedAt: tenantId ? now : null, createdAt: now, updatedAt: now };
      d.robots.push(r);
      if (tenantId) logEvent(d, nextId, now, r.id, 'ASSIGNED_TENANT', tenantId, null);
      return { robot: robotView(d, r) };
    });
  },
  async bulkRobots(b) {
    await wait();
    return tx((d, { now, nextId }) => {
      const serials = b.serialNos.map((x) => checkSerialFormat(x));
      if (new Set(serials).size !== serials.length) throw new ApiError(400, 'The list has the same serial number more than once.');
      const taken = serials.filter((x) => d.robots.some((r) => r.serialNo === x));
      if (taken.length) throw new ApiError(409, `Already in the robot master: ${taken.join(', ')}`);
      const tenantId = b.tenantId ? Number(b.tenantId) : null;
      if (tenantId) findTenant(d, tenantId);
      const out = serials.map((serialNo) => {
        const r = { id: nextId('robot'), serialNo, name: null, manufacturer: clean(b.manufacturer) || 'Keenon', model: clean(b.model) || 'KLEENBOT C40', keenonDeviceId: null,
          purchaseDate: clean(b.purchaseDate), warrantyUntil: clean(b.warrantyUntil), notes: null, status: 'ACTIVE', tenantId, siteId: null, assignedAt: tenantId ? now : null, createdAt: now, updatedAt: now };
        d.robots.push(r);
        if (tenantId) logEvent(d, nextId, now, r.id, 'ASSIGNED_TENANT', tenantId, null);
        return robotView(d, r);
      });
      return { robots: out };
    });
  },
  async updateRobot(id, b) {
    await wait();
    return tx((d, { now }) => {
      const r = d.robots.find((x) => x.id === Number(id));
      if (!r) throw new ApiError(404, 'Robot not found.');
      if (b.serialNo) r.serialNo = checkSerial(d, b.serialNo, r.id);
      Object.assign(r, robotData(b), { updatedAt: now });
      return { robot: robotView(d, r) };
    });
  },
  async assignRobots(robotIds, tenantId) {
    await wait();
    return tx((d, { now, nextId }) => {
      const rs = robotIds.map((i) => d.robots.find((r) => r.id === Number(i)));
      if (rs.some((r) => !r)) throw new ApiError(404, 'One or more robots were not found.');
      if (tenantId) findTenant(d, tenantId);
      if (tenantId && rs.some((r) => r.status === 'RETIRED')) throw new ApiError(409, 'Retired robots cannot be given to a tenant.');
      const changing = rs.filter((r) => r.tenantId !== tenantId);
      for (const r of changing) {
        if (r.tenantId) logEvent(d, nextId, now, r.id, 'UNASSIGNED_TENANT', r.tenantId, r.siteId);
        if (tenantId) logEvent(d, nextId, now, r.id, 'ASSIGNED_TENANT', tenantId, null);
        Object.assign(r, { tenantId, siteId: null, assignedAt: tenantId ? now : null, updatedAt: now });
      }
      return { robots: rs.map((r) => robotView(d, r)), changed: changing.length };
    });
  },
});
Object.assign(mock, {
  async tenantOptions() {
    await wait(150);
    return { tenants: load().tenants.map(({ id, name, code, status }) => ({ id, name, code, status })).sort((a, b) => a.name.localeCompare(b.name)) };
  },
  async deleteTenant(id, confirmCode) {
    await wait();
    return tx((d) => {
      const t = findTenant(d, id);
      if ((confirmCode || '').trim().toLowerCase() !== t.code) throw new ApiError(400, `Type the workspace ID "${t.code}" to confirm.`, { confirmCode: 'Does not match.' });
      const n = d.robots.filter((r) => r.tenantId === t.id).length;
      if (n) throw new ApiError(409, `${t.name} still has ${n} robot${n > 1 ? 's' : ''}. Take ${n > 1 ? 'them' : 'it'} back to stock first.`);
      const k = (d.contracts || []).filter((c) => c.tenantId === t.id).length;
      if (k) throw new ApiError(409, `${t.name} has ${k} AMC/CMC contract${k > 1 ? 's' : ''} on record. Delete ${k > 1 ? 'them' : 'it'} first.`);
      const gone = new Set(d.users.filter((u) => u.tenantId === t.id).map((u) => u.id));
      d.users = d.users.filter((u) => !gone.has(u.id));
      d.tokens = d.tokens.filter((x) => !gone.has(x.userId));
      d.sites = d.sites.filter((x) => x.tenantId !== t.id);
      d.tenants = d.tenants.filter((x) => x.id !== t.id);
      return { deleted: { id: t.id, name: t.name } };
    });
  },
  async deleteUser(tenantId, userId) {
    await wait();
    return tx((d) => {
      const u = d.users.find((x) => x.id === Number(userId) && x.tenantId === Number(tenantId));
      if (!u) throw new ApiError(404, 'User not found in this tenant.');
      if (u.role === 'TENANT_ADMIN' && u.status === 'ACTIVE' && !d.users.some((x) => x.tenantId === u.tenantId && x.id !== u.id && x.role === 'TENANT_ADMIN' && x.status === 'ACTIVE')) {
        throw new ApiError(409, 'This is the only active tenant admin. Make another user admin before removing them.');
      }
      d.users = d.users.filter((x) => x.id !== u.id);
      d.tokens = d.tokens.filter((x) => x.userId !== u.id);
      return { deleted: { id: u.id } };
    });
  },
  async deleteRobot(id) {
    await wait();
    return tx((d) => {
      const r = d.robots.find((x) => x.id === Number(id));
      if (!r) throw new ApiError(404, 'Robot not found.');
      if (r.tenantId) throw new ApiError(409, 'This robot belongs to a tenant. Take it back to stock before deleting it.');
      d.robots = d.robots.filter((x) => x.id !== r.id);
      d.robotEvents = d.robotEvents.filter((e) => e.robotId !== r.id);
      return { deleted: { id: r.id, serialNo: r.serialNo } };
    });
  },
});

function checkSerialFormat(x) {
  const s = x.trim().toUpperCase();
  if (!SERIAL_RE.test(s)) throw new ApiError(400, `"${x}" is not a valid serial number.`);
  return s;
}

// ---- mock overview: mirrors backend/src/routes/adminOverview.js ------------
mock.overview = async () => {
  await wait(250);
  const d = load();
  const soon = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
  const rs = d.robots || [];
  const tu = d.users.filter((u) => u.tenantId);
  const cnt = (rows, id) => rows.filter((r) => r.tenantId === id).length;
  const ref = (t) => (t ? { id: t.id, name: t.name } : null);
  const T = (id) => d.tenants.find((t) => t.id === id);
  return {
    tenants: { total: d.tenants.length, active: d.tenants.filter((t) => t.status === 'ACTIVE').length, suspended: d.tenants.filter((t) => t.status === 'SUSPENDED').length },
    robots: {
      total: rs.length, assigned: rs.filter((r) => r.tenantId).length, inStock: rs.filter((r) => !r.tenantId && r.status !== 'RETIRED').length,
      unmapped: rs.filter((r) => r.tenantId && !r.siteId).length, maintenance: rs.filter((r) => r.status === 'MAINTENANCE').length, retired: rs.filter((r) => r.status === 'RETIRED').length,
    },
    users: { total: tu.length, pendingInvites: tu.filter((u) => !u.hasPassword && u.status === 'ACTIVE').length },
    sites: { total: (d.sites || []).length },
    perTenant: d.tenants
      .map((t) => ({ id: t.id, name: t.name, code: t.code, status: t.status, robots: cnt(rs, t.id), mapped: rs.filter((r) => r.tenantId === t.id && r.siteId).length, sites: cnt(d.sites || [], t.id), users: cnt(tu, t.id) }))
      .filter((t) => t.robots || t.sites || t.users)
      .sort((a, b) => b.robots - a.robots || a.name.localeCompare(b.name)),
    warrantyExpiring: rs.filter((r) => r.warrantyUntil && r.warrantyUntil <= soon && r.status !== 'RETIRED')
      .sort((a, b) => a.warrantyUntil.localeCompare(b.warrantyUntil)).slice(0, 20)
      .map((r) => ({ id: r.id, serialNo: r.serialNo, warrantyUntil: r.warrantyUntil, tenant: ref(T(r.tenantId)) })),
    recentActivity: [...(d.robotEvents || [])].sort((a, b) => b.id - a.id).slice(0, 12).map((e) => {
      const r = rs.find((x) => x.id === e.robotId); const st = (d.sites || []).find((x) => x.id === e.siteId); const u = d.users.find((x) => x.id === e.byUserId);
      return { id: e.id, action: e.action, createdAt: e.createdAt, robot: r ? { id: r.id, serialNo: r.serialNo } : null, tenant: ref(T(e.tenantId)), site: st ? { id: st.id, name: st.name } : null, byUser: u ? { id: u.id, name: u.name } : null };
    }),
    newestTenants: [...d.tenants].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id).slice(0, 5)
      .map(({ id, name, code, status, createdAt }) => ({ id, name, code, status, createdAt })),
  };
};

// ---- mock contracts: mirrors backend/src/routes/adminContracts.js ----------
function contractViewM(d, c, withRobots = true) {
  const t = d.tenants.find((x) => x.id === c.tenantId);
  const u = d.users.find((x) => x.id === c.createdById);
  const { robotIds, createdById, ...rest } = c; // eslint-disable-line no-unused-vars
  return {
    ...rest, ...contractState(c), tenant: t ? { id: t.id, name: t.name, code: t.code } : null, robotCount: robotIds.length,
    robots: withRobots ? robotIds.map((id) => d.robots.find((r) => r.id === id)).filter(Boolean)
      .map((r) => ({ id: r.id, serialNo: r.serialNo, name: r.name, tenantId: r.tenantId, status: r.status, site: robotView(d, r).site, withTenant: r.tenantId === c.tenantId })) : undefined,
    createdBy: u ? { id: u.id, name: u.name } : null,
  };
}
const CNO_RE = /^[A-Z0-9._/-]{3,64}$/;
function checkContract(d, b, cur) {
  const next = { ...cur, ...b };
  const no = String(next.contractNo || '').trim().toUpperCase();
  if (!CNO_RE.test(no)) throw new ApiError(400, 'Enter a valid contract number.', { contractNo: 'Use letters, digits, dots, dashes or slashes.' });
  if (d.contracts.some((c) => c.contractNo === no && c.id !== cur?.id)) throw new ApiError(409, 'A contract with this number already exists.', { contractNo: 'A contract with this number already exists.' });
  if (!next.startDate || !next.endDate) throw new ApiError(400, 'Enter the start and end dates.', { [next.startDate ? 'endDate' : 'startDate']: 'Required.' });
  if (next.endDate <= next.startDate) throw new ApiError(400, 'The end date must be after the start date.', { endDate: 'The end date must be after the start date.' });
  const visits = Number(next.pmVisits ?? 4), done = Number(next.pmVisitsDone ?? 0);
  if (done > visits) throw new ApiError(400, 'Visits done cannot be more than the visits in the contract.', { pmVisitsDone: 'Cannot be more than the visits in the contract.' });
  const ids = [...new Set(next.robotIds || [])];
  const other = ids.map((id) => d.robots.find((r) => r.id === id)).filter((r) => !r || r.tenantId !== next.tenantId);
  if (other.length) throw new ApiError(400, `Not with this tenant: ${other.map((r) => r?.serialNo || '?').join(', ')}`, { robotIds: 'Pick robots that belong to this tenant.' });
  const clash = d.contracts.filter((c) => c.id !== cur?.id && c.startDate <= next.endDate && c.endDate >= next.startDate)
    .flatMap((c) => c.robotIds.filter((id) => ids.includes(id)).map((id) => `${d.robots.find((r) => r.id === id)?.serialNo} (${c.contractNo})`));
  if (clash.length) throw new ApiError(409, `Already under another contract for these dates: ${clash.join(', ')}`, { robotIds: 'Some robots already have a contract for these dates.' });
  const num = (v) => (v === '' || v == null ? null : Number(v));
  return { ...next, contractNo: no, pmVisits: visits, pmVisitsDone: done, value: num(next.value), provider: clean(next.provider), scope: clean(next.scope), notes: clean(next.notes), robotIds: ids };
}
Object.assign(mock, {
  async listContracts({ q = '', tenant = '', type = '', state = '', page = 1, pageSize = 25 } = {}) {
    await wait(250);
    const d = load();
    const s = q.trim().toLowerCase();
    const base = d.contracts.map((c) => contractViewM(d, c, false))
      .filter((c) => !tenant || c.tenantId === Number(tenant)).filter((c) => !type || c.type === type)
      .filter((c) => !s || [c.contractNo, c.provider, c.tenant?.name].some((v) => (v || '').toLowerCase().includes(s)));
    const rows = base.filter((c) => !state || c.state === state).sort((a, b) => a.endDate.localeCompare(b.endDate) || a.id - b.id);
    const n = (k) => base.filter((c) => c.state === k).length;
    return { contracts: rows.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: rows.length,
      summary: { active: n('ACTIVE'), expiring: n('EXPIRING'), expired: n('EXPIRED'), upcoming: n('UPCOMING'), total: base.length } };
  },
  async getContract(id) {
    await wait(200);
    const d = load();
    const c = d.contracts.find((x) => x.id === Number(id));
    if (!c) throw new ApiError(404, 'Contract not found.');
    return { contract: contractViewM(d, c) };
  },
  async createContract(b) {
    await wait();
    return tx((d, { now, nextId }) => {
      if (!d.tenants.some((t) => t.id === Number(b.tenantId))) throw new ApiError(400, 'Pick a tenant.', { tenantId: 'Pick a tenant.' });
      const c = { ...checkContract(d, { ...b, tenantId: Number(b.tenantId) }, null), id: nextId('contract'), createdById: meId(), createdAt: now, updatedAt: now };
      d.contracts.push(c);
      return { contract: contractViewM(d, c) };
    });
  },
  async updateContract(id, b) {
    await wait();
    return tx((d, { now }) => {
      const i = d.contracts.findIndex((x) => x.id === Number(id));
      if (i < 0) throw new ApiError(404, 'Contract not found.');
      const { tenantId, ...rest } = b; // eslint-disable-line no-unused-vars
      d.contracts[i] = { ...checkContract(d, rest, d.contracts[i]), updatedAt: now };
      return { contract: contractViewM(d, d.contracts[i]) };
    });
  },
  async deleteContract(id) {
    await wait();
    return tx((d) => {
      const c = d.contracts.find((x) => x.id === Number(id));
      if (!c) throw new ApiError(404, 'Contract not found.');
      d.contracts = d.contracts.filter((x) => x !== c);
      return { deleted: { id: c.id, contractNo: c.contractNo } };
    });
  },
});
const mockOverview = mock.overview;
mock.overview = async () => {
  const o = await mockOverview();
  const d = load();
  const views = d.contracts.map((c) => contractViewM(d, c, false));
  const inForce = d.contracts.filter((c) => { const s = contractState(c).state; return s === 'ACTIVE' || s === 'EXPIRING'; });
  const covered = new Set(inForce.flatMap((c) => c.robotIds));
  o.contracts = {
    active: inForce.length,
    expiredLast30Days: views.filter((c) => c.state === 'EXPIRED' && c.daysLeft >= -30).length,
    robotsWithoutContract: d.robots.filter((r) => r.tenantId && r.status !== 'RETIRED' && !covered.has(r.id)).length,
    expiring: views.filter((c) => c.state === 'EXPIRING').sort((a, b) => a.endDate.localeCompare(b.endDate)),
  };
  return o;
};

mock.listAudit = (f) => mockListAudit(f);
// Sample mode never sends email: invite and reset links are shown on screen instead.
const MOCK_MAIL = { mode: 'mock', host: null, port: null, from: null, ok: null, error: null, checkedAt: null, failedLast24h: 0, lastFailed: null };
mock.mailStatus = async () => MOCK_MAIL;
mock.mailCheck = async () => MOCK_MAIL;
mock.mailTest = async () => ({ to: null, status: 'LOGGED', error: null, mail: MOCK_MAIL });

// ---- mock super admins: mirrors backend/src/routes/adminUsers.js -----------
const superFind = (d, id) => { const u = d.users.find((x) => x.id === Number(id) && x.role === 'SUPER_ADMIN'); if (!u) throw new ApiError(404, 'Super admin not found.'); return u; };
const anotherActive = (d, id) => d.users.some((x) => x.role === 'SUPER_ADMIN' && x.status === 'ACTIVE' && x.id !== id);
Object.assign(mock, {
  async listSuperAdmins() {
    await wait(200);
    const d = load();
    return { users: d.users.filter((u) => u.role === 'SUPER_ADMIN').map(pub).sort((a, b) => a.status.localeCompare(b.status) || a.name.localeCompare(b.name)), meId: meId() };
  },
  async addSuperAdmin(b) {
    await wait();
    return tx((d, { now, nextId }) => {
      emailFree(d, b.email);
      if (b.sendInvite === false && !b.password) throw new ApiError(400, 'Set a temporary password or send an invite email.', { password: 'Required.' });
      const u = { id: nextId('user'), tenantId: null, name: b.name.trim(), email: b.email, phone: clean(b.phone), role: 'SUPER_ADMIN', status: 'ACTIVE', hasPassword: !!b.password, lastLoginAt: null, createdAt: now, updatedAt: now };
      d.users.push(u);
      return { user: u, invite: b.sendInvite !== false ? mockAccessLink(d, u, 'Robot Fleet Command', now, nextId) : null };
    });
  },
  async updateSuperAdmin(id, { password, ...b }) {
    await wait(350);
    return tx((d, { now }) => {
      const u = superFind(d, id);
      if (b.email) emailFree(d, b.email, u.id);
      if (b.status === 'INACTIVE' && u.status === 'ACTIVE') {
        if (u.id === meId()) throw new ApiError(409, 'You cannot deactivate your own account. Ask another super admin.');
        if (!anotherActive(d, u.id)) throw new ApiError(409, 'This is the only active super admin. Add or activate another one first.');
      }
      for (const [k, v] of Object.entries(b)) if (v !== undefined) u[k] = clean(v);
      if (password) u.hasPassword = true;
      u.updatedAt = now;
      return { user: u };
    });
  },
  async emailSuperAdminLink(id) {
    await wait();
    return tx((d, { now, nextId }) => {
      const u = superFind(d, id);
      if (u.status !== 'ACTIVE') throw new ApiError(409, 'This super admin is deactivated. Activate them first.');
      return { invite: mockAccessLink(d, u, 'Robot Fleet Command', now, nextId) };
    });
  },
  async deleteSuperAdmin(id) {
    await wait();
    return tx((d) => {
      const u = superFind(d, id);
      if (u.id === meId()) throw new ApiError(409, 'You cannot remove your own account. Ask another super admin.');
      if (u.status === 'ACTIVE' && !anotherActive(d, u.id)) throw new ApiError(409, 'This is the only active super admin. Add or activate another one first.');
      d.users = d.users.filter((x) => x.id !== u.id);
      d.tokens = d.tokens.filter((x) => x.userId !== u.id);
      return { deleted: { id: u.id, name: u.name } };
    });
  },
});
const n = (k, one) => `${k} ${one}${k === 1 ? '' : 's'}`;
const SER = (rs) => rs.map((r) => r.serialNo).join(', ');
withAudit(mock, {
  createTenant: (_, r) => ({ action: 'TENANT_CREATED', entityType: 'TENANT', entityId: r.tenant.id, entityLabel: r.tenant.name, tenantId: r.tenant.id, summary: `Added tenant ${r.tenant.name} (${r.tenant.code}) with tenant admin ${r.users[0]?.name}` }),
  updateTenant: ([id, b], r) => ({ action: b.status ? (b.status === 'SUSPENDED' ? 'TENANT_SUSPENDED' : 'TENANT_REACTIVATED') : 'TENANT_UPDATED', entityType: 'TENANT', entityId: Number(id), entityLabel: r.tenant.name, tenantId: Number(id),
    summary: b.status ? `${b.status === 'SUSPENDED' ? 'Suspended' : 'Reactivated'} ${r.tenant.name}` : `Edited ${r.tenant.name}: ${Object.keys(b).join(', ')}` }),
  deleteTenant: (_, r) => ({ action: 'TENANT_DELETED', entityType: 'TENANT', entityLabel: r.deleted.name, summary: `Deleted tenant ${r.deleted.name}` }),
  addUser: ([tid], r) => ({ action: 'USER_ADDED', entityType: 'USER', entityId: r.user.id, entityLabel: r.user.email, tenantId: Number(tid), summary: `Added ${r.user.name} <${r.user.email}>` }),
  updateUser: ([tid, , b], r) => ({ action: b.status ? (b.status === 'ACTIVE' ? 'USER_ACTIVATED' : 'USER_DEACTIVATED') : b.role ? 'USER_ROLE_CHANGED' : b.password ? 'USER_PASSWORD_SET' : 'USER_UPDATED',
    entityType: 'USER', entityId: r.user.id, entityLabel: r.user.email, tenantId: Number(tid), summary: b.role ? `Made ${r.user.name} ${b.role === 'TENANT_ADMIN' ? 'tenant admin' : 'user'}` : `Changed ${r.user.name}: ${Object.keys(b).join(', ')}`,
    details: b.password ? { password: 'changed' } : null }),
  deleteUser: ([tid, uid]) => ({ action: 'USER_DELETED', entityType: 'USER', entityId: Number(uid), tenantId: Number(tid), summary: `Removed user #${uid}` }),
  emailLink: ([tid, uid]) => ({ action: 'USER_LINK_SENT', entityType: 'USER', entityId: Number(uid), tenantId: Number(tid), summary: 'Emailed a sign-in link' }),
  createRobot: (_, r) => ({ action: 'ROBOT_ADDED', entityType: 'ROBOT', entityId: r.robot.id, entityLabel: r.robot.serialNo, tenantId: r.robot.tenantId, summary: `Added robot ${r.robot.serialNo}` }),
  bulkRobots: (_, r) => ({ action: 'ROBOTS_ADDED', entityType: 'ROBOT', entityLabel: n(r.robots.length, 'robot'), tenantId: r.robots[0]?.tenantId ?? null, summary: `Added ${n(r.robots.length, 'robot')} (${SER(r.robots)})` }),
  updateRobot: ([, b], r) => ({ action: b.status ? 'ROBOT_STATUS_CHANGED' : 'ROBOT_UPDATED', entityType: 'ROBOT', entityId: r.robot.id, entityLabel: r.robot.serialNo, tenantId: r.robot.tenantId, summary: `Edited robot ${r.robot.serialNo}` }),
  assignRobots: ([, tid], r) => (r.changed ? { action: tid ? 'ROBOTS_ASSIGNED' : 'ROBOTS_UNASSIGNED', entityType: 'ROBOT', entityLabel: n(r.changed, 'robot'), tenantId: tid || null,
    summary: tid ? `Gave ${SER(r.robots)} to ${r.robots[0]?.tenant?.name}` : `Took ${SER(r.robots)} back to stock` } : null),
  deleteRobot: (_, r) => ({ action: 'ROBOT_DELETED', entityType: 'ROBOT', entityLabel: r.deleted.serialNo, summary: `Deleted robot ${r.deleted.serialNo}` }),
  createContract: (_, r) => ({ action: 'CONTRACT_ADDED', entityType: 'CONTRACT', entityId: r.contract.id, entityLabel: r.contract.contractNo, tenantId: r.contract.tenantId, summary: `Added ${r.contract.type} ${r.contract.contractNo} for ${r.contract.tenant?.name}` }),
  updateContract: (_, r) => ({ action: 'CONTRACT_UPDATED', entityType: 'CONTRACT', entityId: r.contract.id, entityLabel: r.contract.contractNo, tenantId: r.contract.tenantId, summary: `Edited ${r.contract.contractNo}` }),
  addSuperAdmin: (_, r) => ({ action: 'SUPER_ADMIN_ADDED', entityType: 'USER', entityId: r.user.id, entityLabel: r.user.email, summary: `Added super admin ${r.user.name} <${r.user.email}>` }),
  updateSuperAdmin: ([, b], r) => ({ action: b.status ? (b.status === 'ACTIVE' ? 'USER_ACTIVATED' : 'USER_DEACTIVATED') : b.password ? 'USER_PASSWORD_SET' : 'USER_UPDATED', entityType: 'USER', entityId: r.user.id, entityLabel: r.user.email,
    summary: `Changed super admin ${r.user.name}: ${Object.keys(b).join(', ')}`, details: b.password ? { password: 'changed' } : null }),
  deleteSuperAdmin: (_, r) => ({ action: 'SUPER_ADMIN_REMOVED', entityType: 'USER', entityId: r.deleted.id, summary: `Removed super admin ${r.deleted.name}` }),
  deleteContract: (_, r) => ({ action: 'CONTRACT_DELETED', entityType: 'CONTRACT', entityLabel: r.deleted.contractNo, summary: `Deleted ${r.deleted.contractNo}` }),
});

export const adminApi = MODE === 'http' ? http : mock;
