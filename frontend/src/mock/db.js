// Browser-only stand-in for the tenants and users tables, used when VITE_API_MODE=mock.
// Same shape as the backend: integer auto-increment ids, integer tenantId foreign keys.
// Passwords are not stored; mock sign-in accepts any password of 8+ characters once a user has one
// (hasPassword). Emails are not sent: they are kept in `emails` and the link is shown to the super admin.

const KEY = 'cleanops.mock.db.v1';
const now = () => new Date().toISOString();

function seed() {
  const t = '2026-11-02T09:30:00.000Z';
  return {
    seq: { tenant: 1, user: 3, email: 0, site: 2, robot: 8, event: 0 },
    tokens: [],
    emails: [],
    ...seedRobots(t),
    tenants: [{ id: 1, name: 'Demo Facilities Pvt Ltd', code: 'demo', contactEmail: 'manager@demo.test', contactPhone: '+91 98100 00000',
      address: 'Tower B, Cyber City', city: 'Gurugram', fleetSize: '6-20', status: 'ACTIVE', createdById: null, createdAt: t, updatedAt: t }],
    users: [
      { id: 1, tenantId: null, name: 'Platform Admin', email: 'admin@mobilise.co.in', phone: null, role: 'SUPER_ADMIN', status: 'ACTIVE', hasPassword: true, lastLoginAt: null, createdAt: t, updatedAt: t },
      { id: 2, tenantId: 1, name: 'Demo Manager', email: 'manager@demo.test', phone: '+91 98100 00000', role: 'TENANT_ADMIN', status: 'ACTIVE', hasPassword: true, lastLoginAt: null, createdAt: t, updatedAt: t },
      { id: 3, tenantId: 1, name: 'Site Supervisor', email: 'supervisor@demo.test', phone: null, role: 'TENANT_USER', status: 'ACTIVE', hasPassword: true, lastLoginAt: null, createdAt: t, updatedAt: t },
    ],
  };
}

/** Two sites for the demo tenant and 8 robots: 5 given to the demo tenant, 3 still in stock. */
function seedRobots(t) {
  const site = (id, name, city, floors) => ({ id, tenantId: 1, name, code: null, address: null, city, floors, contactName: null, contactPhone: null, status: 'ACTIVE', createdAt: t, updatedAt: t });
  const robot = (i, tenantId, siteId) => ({
    id: i, serialNo: `C40-2410-${String(i).padStart(3, '0')}`, name: null, manufacturer: 'Keenon', model: 'KLEENBOT C40', keenonDeviceId: null,
    purchaseDate: '2026-10-15', warrantyUntil: '2027-10-14', notes: null, status: 'ACTIVE', tenantId, siteId, assignedAt: tenantId ? t : null, createdAt: t, updatedAt: t,
  });
  return {
    sites: [site(1, 'Cyber Hub Tower B', 'Gurugram', 14), site(2, 'Ambience Mall', 'Gurugram', 4)],
    robots: [robot(1, 1, 1), robot(2, 1, 1), robot(3, 1, 1), robot(4, 1, 2), robot(5, 1, null), robot(6, null, null), robot(7, null, null), robot(8, null, null)],
    robotEvents: [],
  };
}

/** Two sample contracts for the demo tenant, dated around today: an AMC ending in 40 days and a CMC well in force. */
function seedContracts() {
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const t = now();
  const c = (id, type, no, start, end, done, robotIds, value) => ({ id, tenantId: 1, type, contractNo: no, provider: 'Authorised Keenon service partner',
    startDate: day(start), endDate: day(end), pmVisits: 4, pmVisitsDone: done, value, notes: null, robotIds, createdById: 1, createdAt: t, updatedAt: t,
    scope: type === 'AMC' ? 'Preventive maintenance visits and labour. Spare parts are billed separately.' : 'Preventive maintenance, breakdown labour and spare parts. Consumables are excluded.' });
  return [c(1, 'AMC', 'AMC-DEMO-26-101', -325, 40, 3, [1, 2, 3], 180000), c(2, 'CMC', 'CMC-DEMO-26-102', -90, 275, 1, [4], 95000)];
}

export function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (d?.tenants && d?.users) {
      d.tokens ??= []; d.emails ??= []; d.seq.email ??= 0;
      if (!d.robots) { Object.assign(d, seedRobots(d.tenants[0]?.createdAt || now())); Object.assign(d.seq, { site: 2, robot: 8, event: 0 }); }
      for (const u of d.users) u.hasPassword ??= true;
      if (!d.contracts) { d.contracts = seedContracts(); d.seq.contract = d.contracts.length; }
      return d;
    }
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

/** Mock "email": issues a one-time link and records the email instead of sending it. */
export function mockAccessLink(d, u, tenantName, now, nextId, purpose = u.hasPassword ? 'RESET' : 'INVITE') {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
  d.tokens.forEach((t) => { if (t.userId === u.id && !t.usedAt) t.usedAt = now; });
  d.tokens.push({ token, userId: u.id, purpose, expiresAt: new Date(Date.now() + 72 * 36e5).toISOString(), usedAt: null });
  const subject = purpose === 'INVITE' ? `You're invited to ${tenantName} on Robot Fleet Command` : 'Reset your Robot Fleet Command password';
  d.emails.push({ id: nextId('email'), userId: u.id, tenantId: u.tenantId, toEmail: u.email, template: purpose === 'INVITE' ? 'invite' : 'reset', subject, status: 'LOGGED', error: null, createdAt: now });
  return { kind: purpose, status: 'LOGGED', error: null, url: `${location.origin}/set-password?token=${token}` };
}
