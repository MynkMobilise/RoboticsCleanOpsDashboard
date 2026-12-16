// Sample-mode audit log, kept in the browser store. Mirrors backend/src/routes/audit.js.

import { load, tx, wait } from './db.js';

function actor() {
  try {
    const s = JSON.parse(localStorage.getItem('cleanops.session') || sessionStorage.getItem('cleanops.session'));
    return { id: s.user.id ?? null, name: s.user.name, role: s.role === 'superadmin' ? 'SUPER_ADMIN' : s.user.role || 'TENANT_ADMIN', tenantId: s.tenant?.id ?? null };
  } catch { return null; }
}

/** Records one entry for the signed-in user. entry: { action, entityType, entityId?, entityLabel?, tenantId?, summary, details? } */
export function mockAudit(entry) {
  const a = actor();
  tx((d, { now }) => {
    d.audit ??= [];
    const id = (d.audit[0]?.id || 0) + 1;
    d.audit.unshift({ id, createdAt: now, ip: '127.0.0.1', details: null, entityId: null, entityLabel: null, tenantId: null, ...entry,
      actor: a ? { id: a.id, name: a.name, role: a.role } : null });
    if (d.audit.length > 500) d.audit.length = 500;
  });
}

/** Wraps mock API methods so each successful call is logged. spec: { method: (args, result) => entry | null } */
export function withAudit(api, spec) {
  for (const [k, make] of Object.entries(spec)) {
    const fn = api[k];
    api[k] = async (...args) => { const r = await fn(...args); const e = make(args, r); if (e) mockAudit(e); return r; };
  }
}

export async function mockListAudit({ q = '', entity = '', action = '', tenant = '', hideLogins = true, from = '', to = '', page = 1, pageSize = 25 } = {}, scope = null) {
  await wait(200);
  const d = load();
  const names = Object.fromEntries(d.tenants.map((t) => [t.id, t.name]));
  const all = (d.audit || []).filter((e) => scope == null || e.tenantId === scope);
  const s = q.trim().toLowerCase();
  const rows = all
    .filter((e) => scope != null || !tenant || (tenant === 'platform' ? e.tenantId == null : e.tenantId === Number(tenant)))
    .filter((e) => !entity || e.entityType === entity)
    .filter((e) => (action ? e.action === action : !hideLogins || !['LOGIN', 'LOGOUT'].includes(e.action)))
    .filter((e) => !from || e.createdAt.slice(0, 10) >= from).filter((e) => !to || e.createdAt.slice(0, 10) <= to)
    .filter((e) => !s || [e.summary, e.entityLabel, e.actor?.name].some((v) => (v || '').toLowerCase().includes(s)));
  const counts = {};
  for (const e of all) counts[e.action] = (counts[e.action] || 0) + 1;
  return {
    entries: rows.slice((page - 1) * pageSize, page * pageSize).map((e) => ({ ...e, tenant: e.tenantId ? { id: e.tenantId, name: names[e.tenantId] } : null })),
    page, pageSize, total: rows.length,
    actions: Object.keys(counts).sort().map((a) => ({ action: a, count: counts[a] })),
  };
}
