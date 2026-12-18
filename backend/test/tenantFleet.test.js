// GET /api/tenant/fleet: what the tenant dashboard is built on. Wipes robots, sites, contracts, users and tenants:
// ALLOW_TEST_DB_WIPE=1 npm test

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { tick } from '../src/telemetry/simulator.js';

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
const iso = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);

let acme, beta;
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
  beta = await prisma.tenant.create({ data: { name: 'Beta', code: 'beta', users: { create: [{ email: 'bo@beta.test', name: 'Bo', role: 'TENANT_ADMIN', passwordHash: pw }] } } });
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}/api`;
  await call('root', 'POST', '/auth/admin/login', { email: 'root@r.test', password: 'secret123' });
  await call('priya', 'POST', '/auth/tenant/login', { email: 'priya@acme.test', password: 'secret123' });
  await call('ravi', 'POST', '/auth/tenant/login', { email: 'ravi@acme.test', password: 'secret123' });
  await call('bo', 'POST', '/auth/tenant/login', { email: 'bo@beta.test', password: 'secret123' });
});
after(async () => { server.close(); await prisma.$disconnect(); });

test('a new tenant gets an empty fleet with counts that explain why', async () => {
  const r = await call('ravi', 'GET', '/tenant/fleet');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.sites, []);
  assert.deepEqual(r.body.robots, []);
  assert.deepEqual(r.body.counts, { sites: 0, activeSites: 0, emptySites: 0, unmappedRobots: 0, robotsOnInactiveSites: 0, awaitingData: 0 });
  assert.equal((await call('root', 'GET', '/tenant/fleet')).status, 403, 'super admins use their own console');
});

test('fleet lists only mapped, non-retired robots at active sites, with today\'s contract', async () => {
  const tower = await call('priya', 'POST', '/tenant/sites', { name: 'Tower A', city: 'Pune', floors: 12 });
  const mall = await call('priya', 'POST', '/tenant/sites', { name: 'Mall B' });
  await call('priya', 'POST', '/tenant/sites', { name: 'Empty C' });
  const closed = await call('priya', 'POST', '/tenant/sites', { name: 'Closed D' });
  const mk = (serialNo, tenantId, extra = {}) => prisma.robot.create({ data: { serialNo, tenantId, ...extra } });
  const r1 = await mk('C40-1', acme.id, { siteId: tower.body.site.id, name: 'Lobby bot' });
  await mk('C40-2', acme.id, { siteId: tower.body.site.id, status: 'MAINTENANCE' });
  const r3 = await mk('C40-3', acme.id, { siteId: mall.body.site.id });
  await mk('C40-4', acme.id); // not mapped
  await mk('C40-5', acme.id, { siteId: mall.body.site.id, status: 'RETIRED' });
  await mk('C40-6', acme.id, { siteId: closed.body.site.id });
  await mk('C40-7', beta.id);
  await call('priya', 'PATCH', `/tenant/sites/${closed.body.site.id}`, { status: 'INACTIVE' });

  // r1: expired contract and a live one; the live one wins
  const c = (b) => call('root', 'POST', '/admin/contracts', { tenantId: acme.id, startDate: iso(-30), endDate: iso(335), ...b });
  assert.equal((await c({ type: 'AMC', contractNo: 'AMC-OLD', startDate: iso(-500), endDate: iso(-135), robotIds: [r1.id] })).status, 201);
  assert.equal((await c({ type: 'CMC', contractNo: 'CMC-NOW', pmVisits: 6, robotIds: [r1.id, r3.id] })).status, 201);

  // mapped robots wait for their first telemetry
  let f = (await call('ravi', 'GET', '/tenant/fleet')).body;
  assert.equal(f.robots.length, 0);
  assert.equal(f.counts.awaitingData, 3);
  await tick(5);

  f = (await call('ravi', 'GET', '/tenant/fleet')).body;
  assert.equal(f.real, true);
  assert.deepEqual(f.sites.map((s) => s.name), ['Mall B', 'Tower A']);
  assert.deepEqual(f.robots.map((r) => [r.id, r.maintenance, r.amc?.no ?? null]), [['C40-1', false, 'CMC-NOW'], ['C40-2', true, null], ['C40-3', false, 'CMC-NOW']]);
  assert.equal(f.robots[0].name, 'Lobby bot');
  assert.equal(f.robots[0].amc.visits, 6);
  assert.equal(f.robots[1].status, 'offline');
  assert.equal('value' in f.robots[0].amc, false, 'contract value stays with Mobilise');
  const zones = new Set(f.floors.flatMap((x) => x.zones.map((z) => z.id)));
  assert.ok(f.robots.every((r) => f.floors.some((x) => x.key === r.floorKey) && zones.has(r.zoneId)));
  assert.ok(f.tasks.length && f.tasks.every((t) => zones.has(t.zoneId)));
  assert.ok(f.faults.every((x) => zones.has(x.zoneId)));
  assert.equal(f.history['C40-1'].length, 30);
  assert.ok(f.history['C40-1'][1].comp > 0);
  assert.ok(f.events.length >= 3);
  assert.deepEqual(f.counts, { sites: 4, activeSites: 3, emptySites: 1, unmappedRobots: 1, robotsOnInactiveSites: 1, awaitingData: 0 });

  const live = (await call('ravi', 'GET', `/tenant/fleet/live?since=${new Date(Date.now() - 60e3).toISOString()}`)).body;
  assert.equal(live.fleetKey, f.fleetKey);
  assert.equal(live.robots.length, 3);
  assert.ok(live.events.length >= 3);

  // the other tenant sees none of it
  const b = (await call('bo', 'GET', '/tenant/fleet')).body;
  assert.deepEqual([b.sites.length, b.robots.length, b.counts.unmappedRobots], [0, 0, 1]);
});

test('robot record: master data, contracts without value, own history only; admins can rename', async () => {
  const r = await prisma.robot.findUnique({ where: { serialNo: 'C40-1' } });
  await prisma.robotAssignment.create({ data: { robotId: r.id, action: 'ASSIGNED_TENANT', tenantId: beta.id } }); // an earlier owner
  await prisma.robotAssignment.create({ data: { robotId: r.id, action: 'MAPPED_SITE', tenantId: acme.id, siteId: r.siteId } });
  const d = await call('ravi', 'GET', `/tenant/robots/${r.id}`);
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(d.body.robot.serialNo, 'C40-1');
  assert.deepEqual(d.body.contracts.map((c) => [c.contractNo, c.state]), [['CMC-NOW', 'ACTIVE'], ['AMC-OLD', 'EXPIRED']]);
  assert.equal('value' in d.body.contracts[0], false);
  assert.deepEqual(d.body.history.map((h) => h.action), ['MAPPED_SITE']);
  assert.equal((await call('bo', 'GET', `/tenant/robots/${r.id}`)).status, 404);

  assert.equal((await call('ravi', 'PATCH', `/tenant/robots/${r.id}`, { name: 'Nope' })).status, 403);
  const n = await call('priya', 'PATCH', `/tenant/robots/${r.id}`, { name: '  Atrium scrubber ' });
  assert.equal(n.body.robot.name, 'Atrium scrubber');
  assert.equal((await call('priya', 'PATCH', `/tenant/robots/${r.id}`, { name: '' })).body.robot.name, null);
  assert.equal(await prisma.auditLog.count({ where: { action: 'ROBOT_RENAMED', entityId: r.id } }), 2);
});
