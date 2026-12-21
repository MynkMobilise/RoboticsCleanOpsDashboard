// The signed-in tenant's own sites and robots (/api/tenant). Same two modes as the rest of the app.
// Tenant admins can add/edit sites and map robots to sites; tenant users can only read.

import { ApiError, load, tx, wait } from '../mock/db.js';
import { adminApi, logEvent, robotView } from '../admin/adminApi.js';

import { notifyUnauthorized } from '../api/session.js';
import { mockListAudit, withAudit } from '../mock/audit.js';
import { contractState } from '../domain/tenancy.js';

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
  fleet: () => req('GET', '/tenant/fleet'),
  fleetLive: (since) => req('GET', `/tenant/fleet/live?since=${encodeURIComponent(since)}`),
  listContracts: () => req('GET', '/tenant/contracts'),
  getRobot: (id) => req('GET', `/tenant/robots/${id}`),
  renameRobot: (id, name) => req('PATCH', `/tenant/robots/${id}`, { name }),
  recordUpkeep: (id, b) => req('POST', `/tenant/robots/${id}/maintenance`, b),
  listUpkeep: (f = {}) => req('GET', `/tenant/maintenance?${new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null))}`),
  listTeam: () => req('GET', '/tenant/team'),
  addTeamUser: (b) => req('POST', '/tenant/team', b),
  updateTeamUser: (id, b) => req('PATCH', `/tenant/team/${id}`, b),
  emailTeamLink: (id) => req('POST', `/tenant/team/${id}/email-link`, {}),
  deleteTeamUser: (id) => req('DELETE', `/tenant/team/${id}`),
  listTasks: (f = {}) => req('GET', `/tenant/reports/tasks?${new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null))}`),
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

/** Same as GET /api/tenant/contracts: the tenant's contracts, newest end date first, without value and notes. */
mock.listContracts = async () => {
  await wait(200);
  const d = load(); const { tenantId } = me();
  const contracts = (d.contracts || []).filter((c) => c.tenantId === tenantId).sort((a, b) => b.endDate.localeCompare(a.endDate) || b.id - a.id)
    .map(({ value, notes, robotIds, ...c }) => { // eslint-disable-line no-unused-vars
      const robots = robotIds.map((id) => d.robots.find((r) => r.id === id)).filter(Boolean).map((r) => robotView(d, r))
        .map((r) => ({ id: r.id, serialNo: r.serialNo, name: r.name, status: r.status, site: r.site, withTenant: r.tenantId === tenantId }));
      return { ...c, ...contractState(c), robotCount: robots.length, robots };
    });
  return { contracts };
};

/** Same as GET /api/tenant/robots/:id. */
mock.getRobot = async (id) => {
  await wait(200);
  const d = load(); const { tenantId } = me();
  const r = d.robots.find((x) => x.id === Number(id) && x.tenantId === tenantId);
  if (!r) throw new ApiError(404, 'Robot not found in your organisation.');
  const contracts = (d.contracts || []).filter((c) => c.tenantId === tenantId && c.robotIds.includes(r.id))
    .map(({ value, notes, robotIds, ...c }) => ({ ...c, ...contractState(c) })).sort((a, b) => b.endDate.localeCompare(a.endDate)); // eslint-disable-line no-unused-vars
  const history = d.robotEvents.filter((e) => e.robotId === r.id && e.tenantId === tenantId).reverse()
    .map((e) => ({ id: e.id, action: e.action, site: d.sites.find((x) => x.id === e.siteId) || null, by: null, at: e.createdAt }));
  const warrantyDays = r.warrantyUntil ? Math.round((new Date(`${r.warrantyUntil}T00:00:00Z`) - new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)) / 864e5) : null;
  return { robot: robotView(d, r), warrantyDays, contracts, history };
};
mock.renameRobot = async (id, name) => {
  await wait();
  const { tenantId } = guardAdmin();
  return tx((d, { now }) => {
    const r = d.robots.find((x) => x.id === Number(id) && x.tenantId === tenantId);
    if (!r) throw new ApiError(404, 'Robot not found in your organisation.');
    r.name = clean(name); r.updatedAt = now;
    return { robot: robotView(d, r) };
  });
};

const COMP_NAMES = { fresh: 'Fresh water tank', sewage: 'Sewage tank', dustbag: 'Dust bag', battery: 'Battery', side: 'Side brushes', sweep: 'Sweeping brush', fiber: 'Sweeping fibre brush',
  mop: 'Dust mopping brush', scrub: 'Scrubber brush', stripF: 'Front water suction rubber strip', stripR: 'Rear water suction rubber strip', hepa: 'HEPA filter' };
const upkeepView = (d, l) => { const r = d.robots.find((x) => x.id === l.robotId); return { ...l, serialNo: r?.serialNo, robotName: r?.name || null, componentName: COMP_NAMES[l.component] }; };
mock.recordUpkeep = async (id, { component, action, note }) => {
  await wait(200);
  const { tenantId } = me();
  let by = null;
  try { by = JSON.parse(localStorage.getItem('cleanops.session') || sessionStorage.getItem('cleanops.session')).user.name; } catch { /* signed out */ }
  return tx((d, { now }) => {
    const r = d.robots.find((x) => x.id === Number(id) && x.tenantId === tenantId);
    if (!r) throw new ApiError(404, 'Robot not found in your organisation.');
    d.upkeep ||= []; d.seq.upkeep ||= 0;
    const l = { id: ++d.seq.upkeep, robotId: r.id, tenantId, component, action, note: clean(note), by, at: now };
    d.upkeep.push(l);
    return { entry: upkeepView(d, l) };
  });
};
mock.listUpkeep = async ({ robotId, limit = 100 } = {}) => {
  await wait(150);
  const d = load(); const { tenantId } = me();
  const entries = (d.upkeep || []).filter((l) => l.tenantId === tenantId && (!robotId || l.robotId === Number(robotId))).sort((a, b) => b.id - a.id).slice(0, limit);
  return { entries: entries.map((l) => upkeepView(d, l)) };
};

/** Same rules as GET /api/tenant/fleet in backend/src/routes/tenantSetup.js. */
mock.fleet = async () => {
  await wait(200);
  const d = load(); const { tenantId } = me();
  const day = new Date().toISOString().slice(0, 10);
  const sites = d.sites.filter((x) => x.tenantId === tenantId).sort((a, b) => a.name.localeCompare(b.name));
  const active = sites.filter((x) => x.status === 'ACTIVE');
  const mapped = d.robots.filter((r) => r.tenantId === tenantId && r.siteId && r.status !== 'RETIRED').sort((a, b) => a.serialNo.localeCompare(b.serialNo));
  const robots = mapped.filter((r) => active.some((x) => x.id === r.siteId));
  const contracts = (d.contracts || []).filter((c) => c.tenantId === tenantId).sort((a, b) => b.startDate.localeCompare(a.startDate) || b.id - a.id);
  const live = (c) => c.startDate <= day && c.endDate >= day;
  const cover = (id) => { const cs = contracts.filter((c) => c.robotIds.includes(id)); return cs.find(live) || cs[0] || null; };
  const withRobots = new Set(robots.map((r) => r.siteId));
  return {
    generatedAt: new Date().toISOString(),
    sites: active.filter((x) => withRobots.has(x.id)).map(({ id, name, code, city, floors }) => ({ id, name, code, city, floors })),
    robots: robots.map((r) => {
      const c = cover(r.id);
      return { id: r.id, serialNo: r.serialNo, name: r.name, model: r.model, siteId: r.siteId, status: r.status, keenonDeviceId: r.keenonDeviceId,
        contract: c && { type: c.type, contractNo: c.contractNo, provider: c.provider, startDate: c.startDate, endDate: c.endDate, pmVisits: c.pmVisits, pmVisitsDone: c.pmVisitsDone, scope: c.scope } };
    }),
    counts: { sites: sites.length, activeSites: active.length, emptySites: active.filter((x) => !withRobots.has(x.id)).length,
      unmappedRobots: d.robots.filter((r) => r.tenantId === tenantId && !r.siteId && r.status !== 'RETIRED').length, robotsOnInactiveSites: mapped.length - robots.length },
  };
};

// Team: the super admin mock already has the tenant-user rules; add the tenant admin's own guards on top.
function meUser() {
  try { return JSON.parse(localStorage.getItem('cleanops.session') || sessionStorage.getItem('cleanops.session')).user.id; } catch { return null; }
}
Object.assign(mock, {
  async listTeam() {
    const { tenantId } = guardAdmin();
    const r = await adminApi.getTenant(tenantId);
    return { users: r.users, meId: meUser() };
  },
  addTeamUser: (b) => adminApi.addUser(guardAdmin().tenantId, b),
  updateTeamUser(id, b) {
    const { tenantId } = guardAdmin();
    if (Number(id) === meUser()) {
      if (b.status === 'INACTIVE') throw new ApiError(409, 'You cannot deactivate your own account. Ask another tenant admin.');
      if (b.role) { const me = load().users.find((u) => u.id === Number(id)); if (me && me.role !== b.role) throw new ApiError(409, 'You cannot change your own role. Ask another tenant admin.'); }
      if (b.password) throw new ApiError(409, 'Change your own password from My profile.');
    }
    return adminApi.updateUser(tenantId, id, b);
  },
  emailTeamLink: (id) => adminApi.emailLink(guardAdmin().tenantId, id),
  deleteTeamUser(id) {
    const { tenantId } = guardAdmin();
    if (Number(id) === meUser()) throw new ApiError(409, 'You cannot remove your own account. Ask another tenant admin.');
    return adminApi.deleteUser(tenantId, id);
  },
});

mock.listAudit = (f) => mockListAudit(f, me().tenantId);
withAudit(mock, {
  createSite: (_, r) => ({ action: 'SITE_ADDED', entityType: 'SITE', entityId: r.site.id, entityLabel: r.site.name, tenantId: me().tenantId, summary: `Added site ${r.site.name}` }),
  updateSite: ([, b], r) => ({ action: 'SITE_UPDATED', entityType: 'SITE', entityId: r.site.id, entityLabel: r.site.name, tenantId: me().tenantId, summary: `Edited site ${r.site.name}: ${Object.keys(b).join(', ')}` }),
  deleteSite: (_, r) => ({ action: 'SITE_DELETED', entityType: 'SITE', entityLabel: r.deleted.name, tenantId: me().tenantId, summary: `Deleted site ${r.deleted.name}` }),
  recordUpkeep: (_, r) => ({ action: 'UPKEEP_RECORDED', entityType: 'ROBOT', entityId: r.entry.robotId, entityLabel: r.entry.serialNo, tenantId: me().tenantId,
    summary: `${r.entry.componentName} ${r.entry.action.toLowerCase()} on ${r.entry.robotName || r.entry.serialNo}` }),
  mapRobots: ([, siteId], r) => (r.changed ? { action: siteId ? 'ROBOTS_MAPPED' : 'ROBOTS_UNMAPPED', entityType: siteId ? 'SITE' : 'ROBOT', tenantId: me().tenantId,
    summary: siteId ? `Mapped ${r.robots.map((x) => x.serialNo).join(', ')} to ${r.robots[0]?.site?.name}` : `Removed ${r.robots.map((x) => x.serialNo).join(', ')} from their site` } : null),
});

export const tenantApi = MODE === 'http' ? http : mock;
