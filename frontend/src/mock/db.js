// Browser-only stand-in for the tenants and users tables, used when VITE_API_MODE=mock.
// Same shape as the backend: integer auto-increment ids, integer tenantId foreign keys.
// Passwords are not stored; mock sign-in accepts any password of 8+ characters.

const KEY = 'cleanops.mock.db.v1';
const now = () => new Date().toISOString();

function seed() {
  const t = '2026-11-02T09:30:00.000Z';
  return {
    seq: { tenant: 1, user: 3 },
    tenants: [{ id: 1, name: 'Demo Facilities Pvt Ltd', code: 'demo', contactEmail: 'manager@demo.test', contactPhone: '+91 98100 00000',
      address: 'Tower B, Cyber City', city: 'Gurugram', fleetSize: '6-20', status: 'ACTIVE', createdById: null, createdAt: t, updatedAt: t }],
    users: [
      { id: 1, tenantId: null, name: 'Platform Admin', email: 'admin@mobilise.co.in', phone: null, role: 'SUPER_ADMIN', status: 'ACTIVE', lastLoginAt: null, createdAt: t, updatedAt: t },
      { id: 2, tenantId: 1, name: 'Demo Manager', email: 'manager@demo.test', phone: '+91 98100 00000', role: 'TENANT_ADMIN', status: 'ACTIVE', lastLoginAt: null, createdAt: t, updatedAt: t },
      { id: 3, tenantId: 1, name: 'Site Supervisor', email: 'supervisor@demo.test', phone: null, role: 'TENANT_USER', status: 'ACTIVE', lastLoginAt: null, createdAt: t, updatedAt: t },
    ],
  };
}

export function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (d?.tenants && d?.users) return d;
  } catch { /* fall through to seed */ }
  const d = seed();
  save(d);
  return d;
}

export function save(d) { localStorage.setItem(KEY, JSON.stringify(d)); }

/** Runs fn on a fresh copy of the store and saves it if fn does not throw. */
export function tx(fn) {
  const d = load();
  const out = fn(d, { now: now(), nextId: (table) => { d.seq[table] += 1; return d.seq[table]; } });
  save(d);
  return out;
}

export const wait = (ms = 450) => new Promise((r) => setTimeout(r, ms));

export class ApiError extends Error {
  constructor(status, message, fields) { super(message); this.status = status; this.fields = fields; }
}
