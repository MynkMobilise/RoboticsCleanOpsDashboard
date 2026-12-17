// Robot master and site mapping. Wipes robots, sites, users and tenants: ALLOW_TEST_DB_WIPE=1 npm test

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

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

let acme, beta, priya;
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
  priya = (await prisma.user.findUnique({ where: { email: 'priya@acme.test' } })).id;
});
after(async () => { server.close(); await prisma.$disconnect(); });

let ids;

test('super admin adds robots, alone and in bulk, with integer ids', async () => {
  const one = await call('root', 'POST', '/admin/robots', { serialNo: 'c40-0001', name: 'Lobby bot', purchaseDate: '2026-10-01' });
  assert.equal(one.status, 201, JSON.stringify(one.body));
  assert.equal(typeof one.body.robot.id, 'number');
  assert.equal(one.body.robot.serialNo, 'C40-0001');
  assert.equal(one.body.robot.model, 'KLEENBOT C40');
  assert.equal(one.body.robot.purchaseDate, '2026-10-01');
  assert.equal((await call('root', 'POST', '/admin/robots', { serialNo: 'C40-0001' })).status, 409);

  const bulk = await call('root', 'POST', '/admin/robots/bulk', { serialNos: ['C40-0002', 'C40-0003', 'C40-0004', 'C40-0005', 'C40-0006'], tenantId: acme.id });
  assert.equal(bulk.status, 201, JSON.stringify(bulk.body));
  assert.equal(bulk.body.robots.length, 5);
  assert.ok(bulk.body.robots.every((r) => r.tenantId === acme.id && r.tenant.name === 'Acme'));
  ids = bulk.body.robots.map((r) => r.id);
  assert.equal((await call('root', 'POST', '/admin/robots/bulk', { serialNos: ['C40-0007', 'C40-0002'] })).status, 409);
  assert.equal(await prisma.robot.count(), 6, 'bulk insert is all or nothing');

  const list = await call('root', 'GET', '/admin/robots?tenant=none');
  assert.deepEqual(list.body.robots.map((r) => r.serialNo), ['C40-0001']);
  assert.equal(list.body.summary.total, 6);
  assert.equal(list.body.summary.assigned, 5);
});

test('tenants cannot use the robot master', async () => {
  assert.equal((await call('priya', 'GET', '/admin/robots')).status, 403);
});

test('tenant admin adds sites and maps their robots; users can only look', async () => {
  const s = await call('priya', 'POST', '/tenant/sites', { name: 'Tower A', city: 'Pune', floors: '12' });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  assert.equal(s.body.site.floors, 12);
  assert.equal((await call('priya', 'POST', '/tenant/sites', { name: 'Tower A' })).status, 409);
  const b = await call('priya', 'POST', '/tenant/sites', { name: 'Mall B' });
  assert.equal((await call('ravi', 'POST', '/tenant/sites', { name: 'Nope' })).status, 403);

  const map = await call('priya', 'POST', '/tenant/robots/map', { robotIds: ids.slice(0, 3), siteId: s.body.site.id });
  assert.equal(map.status, 200, JSON.stringify(map.body));
  assert.equal(map.body.changed, 3);
  await call('priya', 'POST', '/tenant/robots/map', { robotIds: ids.slice(3), siteId: b.body.site.id });
  assert.equal((await call('ravi', 'POST', '/tenant/robots/map', { robotIds: ids, siteId: null })).status, 403);

  const sites = await call('ravi', 'GET', '/tenant/sites');
  assert.deepEqual(sites.body.sites.map((x) => [x.name, x.robotCount]), [['Mall B', 2], ['Tower A', 3]]);
  const robots = await call('ravi', 'GET', '/tenant/robots');
  assert.equal(robots.body.robots.length, 5);

  // another tenant sees none of this and cannot map Acme robots
  assert.equal((await call('bo', 'GET', '/tenant/robots')).body.robots.length, 0);
  assert.equal((await call('bo', 'POST', '/tenant/robots/map', { robotIds: [ids[0]], siteId: null })).status, 404);
  const boSite = await call('bo', 'POST', '/tenant/sites', { name: 'Beta HQ' });
  assert.equal((await call('priya', 'POST', '/tenant/robots/map', { robotIds: [ids[0]], siteId: boSite.body.site.id })).status, 400);
});

test('moving a robot to another tenant clears its site and keeps history', async () => {
  const r = await call('root', 'POST', '/admin/robots/assign', { robotIds: [ids[0]], tenantId: beta.id });
  assert.equal(r.status, 200);
  assert.equal(r.body.robots[0].tenantId, beta.id);
  assert.equal(r.body.robots[0].siteId, null);
  const h = await call('root', 'GET', `/admin/robots/${ids[0]}`);
  assert.deepEqual(h.body.history.map((x) => x.action), ['ASSIGNED_TENANT', 'UNASSIGNED_TENANT', 'MAPPED_SITE', 'ASSIGNED_TENANT']);
  assert.equal(h.body.history.at(-2).byUserId, priya);
  const t = await call('root', 'GET', `/admin/tenants/${acme.id}`);
  assert.equal(t.body.tenant.robotCount, 4);
  assert.equal(t.body.tenant.siteCount, 2);
  const tr = await call('root', 'GET', `/admin/tenants/${acme.id}/robots`);
  assert.equal(tr.body.robots.length, 4);
});

test('retired robots cannot be given to a tenant', async () => {
  const free = (await prisma.robot.findUnique({ where: { serialNo: 'C40-0001' } })).id;
  assert.equal((await call('root', 'PATCH', `/admin/robots/${free}`, { status: 'RETIRED' })).status, 200);
  assert.equal((await call('root', 'POST', '/admin/robots/assign', { robotIds: [free], tenantId: acme.id })).status, 409);
  const back = await call('root', 'POST', '/admin/robots/assign', { robotIds: [ids[1]], tenantId: null });
  assert.equal(back.body.robots[0].tenantId, null);
});

test('robot list pages', async () => {
  const p1 = await call('root', 'GET', '/admin/robots?pageSize=4&page=1');
  const p2 = await call('root', 'GET', '/admin/robots?pageSize=4&page=2');
  assert.equal(p1.body.total, 6);
  assert.equal(p1.body.robots.length, 4);
  assert.equal(p2.body.robots.length, 2);
  assert.equal(new Set([...p1.body.robots, ...p2.body.robots].map((r) => r.id)).size, 6);
});

test('platform overview counts tenants, robots and unmapped robots', async () => {
  const o = await call('root', 'GET', '/admin/overview');
  assert.equal(o.status, 200, JSON.stringify(o.body));
  assert.equal(o.body.tenants.total, 2);
  assert.equal(o.body.robots.total, 6);
  assert.equal(o.body.robots.retired, 1);
  assert.equal(o.body.robots.assigned + o.body.robots.inStock + 1, 6);
  const acmeRow = o.body.perTenant.find((t) => t.code === 'acme');
  assert.equal(acmeRow.sites, 2);
  assert.ok(acmeRow.mapped <= acmeRow.robots);
  assert.ok(o.body.recentActivity.length > 0);
  assert.equal((await call('priya', 'GET', '/admin/overview')).status, 403);
});

test('only robots in stock can be deleted', async () => {
  assert.equal((await call('root', 'DELETE', `/admin/robots/${ids[2]}`)).status, 409);
  const free = (await prisma.robot.findUnique({ where: { serialNo: 'C40-0001' } })).id;
  const r = await call('root', 'DELETE', `/admin/robots/${free}`);
  assert.equal(r.status, 200);
  assert.equal(await prisma.robot.count({ where: { id: free } }), 0);
});

test('tenant admin can delete only an empty site', async () => {
  const sites = (await call('priya', 'GET', '/tenant/sites')).body.sites;
  const full = sites.find((s) => s.robotCount > 0);
  assert.equal((await call('priya', 'DELETE', `/tenant/sites/${full.id}`)).status, 409);
  const empty = await call('priya', 'POST', '/tenant/sites', { name: 'Temp' });
  assert.equal((await call('ravi', 'DELETE', `/tenant/sites/${empty.body.site.id}`)).status, 403);
  assert.equal((await call('priya', 'DELETE', `/tenant/sites/${empty.body.site.id}`)).status, 200);
});

test('a tenant with robots cannot be deleted; after taking them back it can, with its users and sites', async () => {
  const wrong = await call('root', 'DELETE', `/admin/tenants/${acme.id}`, { confirmCode: 'nope' });
  assert.equal(wrong.status, 400);
  const blocked = await call('root', 'DELETE', `/admin/tenants/${acme.id}`, { confirmCode: 'acme' });
  assert.equal(blocked.status, 409);
  const left = (await call('root', 'GET', `/admin/robots?tenant=${acme.id}`)).body.robots.map((r) => r.id);
  await call('root', 'POST', '/admin/robots/assign', { robotIds: left, tenantId: null });
  const ok = await call('root', 'DELETE', `/admin/tenants/${acme.id}`, { confirmCode: 'ACME' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(await prisma.user.count({ where: { email: { endsWith: '@acme.test' } } }), 0);
  assert.equal(await prisma.site.count({ where: { tenantId: acme.id } }), 0);
  assert.ok(await prisma.robotAssignment.count() > 0, 'robot history is kept');
  assert.equal((await call('priya', 'GET', '/tenant/sites')).status, 401, 'deleted users are signed out');
});

test('serial numbers may be MAC-style or contain # and _', async () => {
  const mac = await call('root', 'POST', '/admin/robots', { serialNo: '88:49:2d:a0:4d:2d' });
  assert.equal(mac.status, 201, JSON.stringify(mac.body));
  assert.equal(mac.body.robot.serialNo, '88:49:2D:A0:4D:2D');
  const bulk = await call('root', 'POST', '/admin/robots/bulk', { serialNos: ['KB#0042', 'C40_A.7/2'] });
  assert.equal(bulk.status, 201, JSON.stringify(bulk.body));
  assert.equal((await call('root', 'POST', '/admin/robots', { serialNo: 'bad serial!' })).status, 400);
  for (const r of [mac.body.robot, ...bulk.body.robots]) assert.equal((await call('root', 'DELETE', `/admin/robots/${r.id}`)).status, 200);
});
