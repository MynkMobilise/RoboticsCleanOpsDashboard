// AMC/CMC contracts and expiry reminders. Wipes contracts, robots, sites, users and tenants: ALLOW_TEST_DB_WIPE=1 npm test

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { outbox } from '../src/lib/mailer.js';
import { runContractAlerts, stageFor } from '../src/lib/contractAlerts.js';

let server, base;
const jars = {};
async function call(who, method, path, body) {
  const res = await fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', ...(jars[who] ? { Cookie: jars[who] } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const c = res.headers.get('set-cookie');
  if (c) jars[who] = c.split(';')[0];
  return { status: res.status, body: await res.json() };
}

const DAY = 864e5;
const iso = (n) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
let acme, beta, acmeRobots, betaRobot;

before(async () => {
  if (process.env.ALLOW_TEST_DB_WIPE !== '1') throw new Error('Refusing to wipe tables: set ALLOW_TEST_DB_WIPE=1 and use a throwaway DB_NAME.');
  await prisma.contract.deleteMany(); await prisma.robotAssignment.deleteMany(); await prisma.robot.deleteMany(); await prisma.site.deleteMany();
  await prisma.tenant.updateMany({ data: { createdById: null } });
  await prisma.user.deleteMany(); await prisma.tenant.deleteMany();
  const pw = await hashPassword('secret123');
  await prisma.user.create({ data: { email: 'root@r.test', name: 'Root', role: 'SUPER_ADMIN', passwordHash: pw } });
  acme = await prisma.tenant.create({ data: { name: 'Acme', code: 'acme', users: { create: [
    { email: 'priya@acme.test', name: 'Priya', role: 'TENANT_ADMIN', passwordHash: pw },
    { email: 'ravi@acme.test', name: 'Ravi', role: 'TENANT_USER', passwordHash: pw },
  ] } } });
  beta = await prisma.tenant.create({ data: { name: 'Beta', code: 'beta' } });
  acmeRobots = [];
  for (let i = 1; i <= 4; i++) acmeRobots.push((await prisma.robot.create({ data: { serialNo: `AC-${i}`, tenantId: acme.id } })).id);
  betaRobot = (await prisma.robot.create({ data: { serialNo: 'BE-1', tenantId: beta.id } })).id;
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}/api`;
  await call('root', 'POST', '/auth/admin/login', { email: 'root@r.test', password: 'secret123' });
  await call('ravi', 'POST', '/auth/tenant/login', { email: 'ravi@acme.test', password: 'secret123' });
});
after(async () => { server.close(); await prisma.$disconnect(); });

let amc;
test('super admin adds an AMC for a tenant covering some of its robots', async () => {
  const r = await call('root', 'POST', '/admin/contracts', {
    tenantId: acme.id, type: 'AMC', contractNo: 'amc-acme-01', provider: 'Keenon partner', startDate: iso(-300), endDate: iso(65),
    pmVisits: 4, pmVisitsDone: 3, value: '125000', robotIds: [acmeRobots[0], acmeRobots[1], acmeRobots[1]],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  amc = r.body.contract;
  assert.equal(typeof amc.id, 'number');
  assert.equal(amc.contractNo, 'AMC-ACME-01');
  assert.equal(amc.state, 'ACTIVE');
  assert.equal(amc.daysLeft, 65);
  assert.equal(amc.value, 125000);
  assert.equal(amc.robotCount, 2);
  assert.ok(amc.robots.every((x) => x.withTenant));
});

test('contract rules: dates in order, unique number, own robots only, no double cover', async () => {
  const bad = (b) => call('root', 'POST', '/admin/contracts', { tenantId: acme.id, type: 'CMC', contractNo: 'CMC-X', startDate: iso(0), endDate: iso(365), ...b });
  assert.equal((await bad({ endDate: iso(-1) })).status, 400);
  assert.equal((await bad({ pmVisits: 2, pmVisitsDone: 3 })).status, 400);
  assert.equal((await bad({ contractNo: 'AMC-ACME-01' })).status, 409);
  const other = await bad({ robotIds: [betaRobot] });
  assert.equal(other.status, 400);
  assert.match(other.body.message, /BE-1/);
  const twice = await bad({ robotIds: [acmeRobots[0]] });
  assert.equal(twice.status, 409);
  assert.match(twice.body.message, /AC-1 \(AMC-ACME-01\)/);
  // A renewal that starts after the AMC ends is fine for the same robots.
  const renewal = await bad({ contractNo: 'AMC-ACME-02', type: 'AMC', startDate: iso(66), endDate: iso(430), robotIds: [acmeRobots[0], acmeRobots[1]] });
  assert.equal(renewal.status, 201, JSON.stringify(renewal.body));
  assert.equal(renewal.body.contract.state, 'UPCOMING');
});

test('list filters by state and type with summary counts', async () => {
  await call('root', 'POST', '/admin/contracts', { tenantId: beta.id, type: 'CMC', contractNo: 'CMC-BETA-01', startDate: iso(-400), endDate: iso(-35), robotIds: [betaRobot] });
  const all = await call('root', 'GET', '/admin/contracts');
  assert.equal(all.status, 200);
  assert.equal(all.body.total, 3);
  assert.deepEqual(all.body.summary, { active: 1, expiring: 0, expired: 1, upcoming: 1, total: 3 });
  assert.equal((await call('root', 'GET', '/admin/contracts?state=EXPIRED')).body.contracts[0].contractNo, 'CMC-BETA-01');
  assert.equal((await call('root', 'GET', `/admin/contracts?tenant=${acme.id}&type=AMC`)).body.total, 2);
  assert.equal((await call('root', 'GET', '/admin/contracts?q=beta')).body.total, 1);
  assert.equal((await call('ravi', 'GET', '/admin/contracts')).status, 403);
});

test('edit replaces the robots, re-checks cover, and moving the end date updates the state', async () => {
  const clash = await call('root', 'PATCH', `/admin/contracts/${amc.id}`, { endDate: iso(100) });
  assert.equal(clash.status, 409, 'would overlap the renewal');
  const r = await call('root', 'PATCH', `/admin/contracts/${amc.id}`, { endDate: iso(20), robotIds: [acmeRobots[0], acmeRobots[2]], pmVisitsDone: 4 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.contract.state, 'EXPIRING');
  assert.deepEqual(r.body.contract.robots.map((x) => x.serialNo), ['AC-1', 'AC-3']);
  assert.equal((await call('root', 'PATCH', `/admin/contracts/${amc.id}`, { pmVisitsDone: 5 })).status, 400);
});

test('tenant users see their own contracts without the price', async () => {
  const r = await call('ravi', 'GET', '/tenant/contracts');
  assert.equal(r.status, 200);
  assert.equal(r.body.contracts.length, 2);
  assert.ok(r.body.contracts.every((c) => c.tenantId === acme.id && !('value' in c)));
});

test('overview lists expiring contracts and robots without cover', async () => {
  const o = await call('root', 'GET', '/admin/overview');
  assert.equal(o.status, 200);
  assert.equal(o.body.contracts.expiring.length, 1);
  assert.equal(o.body.contracts.expiring[0].contractNo, 'AMC-ACME-01');
  assert.equal(o.body.contracts.expiredLast30Days, 0);
  // AC-2 and AC-4 at Acme, BE-1 at Beta (its contract expired) have no contract in force today.
  assert.equal(o.body.contracts.robotsWithoutContract, 3);
});

test('expiry reminders go out once per step to super admins and tenant admins', async () => {
  assert.equal(stageFor(70), null);
  assert.equal(stageFor(45), 60);
  assert.equal(stageFor(20), 30);
  assert.equal(stageFor(7), 7);
  assert.equal(stageFor(0), 0);
  assert.equal(stageFor(-3), 0);
  assert.equal(stageFor(-8), null);
  outbox.length = 0;
  const first = await runContractAlerts();
  assert.equal(first.sent, 2, 'root and priya, for AMC-ACME-01 at the 30-day step');
  assert.deepEqual(outbox.map((m) => m.to).sort(), ['priya@acme.test', 'root@r.test']);
  assert.match(outbox[0].subject, /AMC-ACME-01 for Acme ends in 20 days/);
  assert.equal((await runContractAlerts()).sent, 0, 'not sent twice');
  // Seven days later the 7-day reminder is due.
  const later = await runContractAlerts(new Date(Date.now() + 13 * DAY));
  assert.equal(later.sent, 2);
  assert.equal((await prisma.contract.findUnique({ where: { id: amc.id } })).alertedAt, 7);
  // Extending the end date re-arms the reminders.
  await call('root', 'PATCH', `/admin/contracts/${amc.id}`, { endDate: iso(50) });
  assert.equal((await prisma.contract.findUnique({ where: { id: amc.id } })).alertedAt, null);
});

test('a tenant with contracts cannot be deleted; contracts can be', async () => {
  await prisma.robot.updateMany({ where: { tenantId: beta.id }, data: { tenantId: null } });
  const d = await call('root', 'DELETE', `/admin/tenants/${beta.id}`, { confirmCode: 'beta' });
  assert.equal(d.status, 409);
  assert.match(d.body.message, /contract/);
  const list = await call('root', 'GET', `/admin/contracts?tenant=${beta.id}`);
  assert.equal((await call('root', 'DELETE', `/admin/contracts/${list.body.contracts[0].id}`)).status, 200);
  assert.equal((await call('root', 'DELETE', `/admin/tenants/${beta.id}`, { confirmCode: 'beta' })).status, 200);
});
