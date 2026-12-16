// The signed-in tenant's own sites and robots (/api/tenant). Same two modes as the rest of the app.
// Tenant admins can add/edit sites and map robots to sites; tenant users can only read.

import { ApiError, load, tx, wait } from '../mock/db.js';
import { logEvent, robotView } from '../admin/adminApi.js';

import { notifyUnauthorized } from '../api/session.js';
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
  if (!res.ok) throw new ApiError(res.status, data.message || `Request failed (${res.status})`, data.fields);
  return data;
}

const http = {
  listSites: () => req('GET', '/tenant/sites'),
  createSite: (b) => req('POST', '/tenant/sites', b),
  updateSite: (id, b) => req('PATCH', `/tenant/sites/${id}`, b),
  deleteSite: (id) => req('DELETE', `/tenant/sites/${id}`),
  listRobots: () => req('GET', '/tenant/robots'),
  mapRobots: (robotIds, siteId) => req('POST', '/tenant/robots/map', { robotIds, siteId }),
  listAudit: (f = {}) => req('GET', `/tenant/audit?${new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null))}`),
};

// ---- mock -----------------------------------------------------------------
function me() {
  try {
    const s = JSON.parse(localStorage.getItem('cleanops.session') || sessionStorage.getItem('cleanops.session'));
    return { tenantId: s.tenant?.id ?? null, admin: s.user.role === 'TENANT_ADMIN' || !s.user.role };
  } catch { return { tenantId: null, admin: false }; }
}
const clean = (v) => (typeof v === 'string' ? v.trim() || null : v ?? null);
const SITE_KEYS = ['name', 'code', 'address', 'city', 'floors', 'contactName', 'contactPhone', 'status'];
function siteData(b) {
  const o = {};
  for (const k of SITE_KEYS) if (b[k] !== undefined) o[k] = k === 'floors' ? (b[k] === '' || b[k] == null ? null : Number(b[k])) : clean(b[k]);
  return o;
}
function guardAdmin() {
  const m = me();
  if (!m.admin) throw new ApiError(403, 'Only your tenant admin can change sites and robot mapping.');
  return m;
}
const siteView = (d, x) => ({ ...x, robotCount: d.robots.filter((r) => r.siteId === x.id).length });

const mock = {
  async listSites() {
    await wait(250);
    const d = load(); const { tenantId } = me();
    return { sites: d.sites.filter((x) => x.tenantId === tenantId).sort((a, b) => a.name.localeCompare(b.name)).map((x) => siteView(d, x)) };
  },
  async createSite(b) {
    await wait();
    const { tenantId } = guardAdmin();
    return tx((d, { now, nextId }) => {
      const data = siteData(b);
      if (!data.name || data.name.length < 2) throw new ApiError(400, 'name: Enter at least 2 characters.', { name: 'Enter at least 2 characters.' });
      if (d.sites.some((x) => x.tenantId === tenantId && x.name === data.name)) throw new ApiError(409, 'You already have a site with this name.', { name: 'Already used.' });
      const x = { id: nextId('site'), tenantId, code: null, address: null, city: null, floors: null, contactName: null, contactPhone: null, status: 'ACTIVE', ...data, createdAt: now, updatedAt: now };
      d.sites.push(x);
      return { site: siteView(d, x) };
    });
  },
  async updateSite(id, b) {
    await wait();
    const { tenantId } = guardAdmin();
    return tx((d, { now }) => {
      const x = d.sites.find((y) => y.id === Number(id) && y.tenantId === tenantId);
      if (!x) throw new ApiError(404, 'Site not found.');
      const data = siteData(b);
      if (data.name && d.sites.some((y) => y.tenantId === tenantId && y.name === data.name && y.id !== x.id)) throw new ApiError(409, 'You already have a site with this name.', { name: 'Already used.' });
      Object.assign(x, data, { updatedAt: now });
      return { site: siteView(d, x) };
    });
  },
  async deleteSite(id) {
    await wait();
    const { tenantId } = guardAdmin();
    return tx((d) => {
      const x = d.sites.find((y) => y.id === Number(id) && y.tenantId === tenantId);
      if (!x) throw new ApiError(404, 'Site not found.');
      const n = d.robots.filter((r) => r.siteId === x.id).length;
      if (n) throw new ApiError(409, `${x.name} still has ${n} robot${n > 1 ? 's' : ''}. Move or unmap ${n > 1 ? 'them' : 'it'} first.`);
      d.sites = d.sites.filter((y) => y.id !== x.id);
      return { deleted: { id: x.id, name: x.name } };
    });
  },
  async listRobots() {
    await wait(250);
    const d = load(); const { tenantId } = me();
    return { robots: d.robots.filter((r) => r.tenantId === tenantId).sort((a, b) => a.serialNo.localeCompare(b.serialNo)).map((r) => robotView(d, r)) };
  },
  async mapRobots(robotIds, siteId) {
    await wait();
    const { tenantId } = guardAdmin();
    return tx((d, { now, nextId }) => {
      if (siteId) {
        const x = d.sites.find((y) => y.id === siteId && y.tenantId === tenantId);
        if (!x) throw new ApiError(400, 'That site does not belong to your organisation.');
        if (x.status !== 'ACTIVE') throw new ApiError(409, 'This site is inactive. Activate it before adding robots.');
      }
      const rs = robotIds.map((i) => d.robots.find((r) => r.id === i && r.tenantId === tenantId));
      if (rs.some((r) => !r)) throw new ApiError(404, 'One or more robots are not assigned to your organisation.');
      const changing = rs.filter((r) => r.siteId !== siteId);
      for (const r of changing) {
        if (r.siteId) logEvent(d, nextId, now, r.id, 'UNMAPPED_SITE', tenantId, r.siteId);
        if (siteId) logEvent(d, nextId, now, r.id, 'MAPPED_SITE', tenantId, siteId);
        r.siteId = siteId; r.updatedAt = now;
      }
      return { robots: rs.map((r) => robotView(d, r)), changed: changing.length };
    });
  },
};

mock.listAudit = (f) => mockListAudit(f, me().tenantId);
withAudit(mock, {
  createSite: (_, r) => ({ action: 'SITE_ADDED', entityType: 'SITE', entityId: r.site.id, entityLabel: r.site.name, tenantId: me().tenantId, summary: `Added site ${r.site.name}` }),
  updateSite: ([, b], r) => ({ action: 'SITE_UPDATED', entityType: 'SITE', entityId: r.site.id, entityLabel: r.site.name, tenantId: me().tenantId, summary: `Edited site ${r.site.name}: ${Object.keys(b).join(', ')}` }),
  deleteSite: (_, r) => ({ action: 'SITE_DELETED', entityType: 'SITE', entityLabel: r.deleted.name, tenantId: me().tenantId, summary: `Deleted site ${r.deleted.name}` }),
  mapRobots: ([, siteId], r) => (r.changed ? { action: siteId ? 'ROBOTS_MAPPED' : 'ROBOTS_UNMAPPED', entityType: siteId ? 'SITE' : 'ROBOT', tenantId: me().tenantId,
    summary: siteId ? `Mapped ${r.robots.map((x) => x.serialNo).join(', ')} to ${r.robots[0]?.site?.name}` : `Removed ${r.robots.map((x) => x.serialNo).join(', ')} from their site` } : null),
});

export const tenantApi = MODE === 'http' ? http : mock;
