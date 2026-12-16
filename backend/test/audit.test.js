// Audit log: changes are recorded with who, what and when. Wipes tables: ALLOW_TEST_DB_WIPE=1 npm test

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
const log = async (q = '') => (await call('root', 'GET', `/admin/audit?pageSize=100${q}`)).body;

before(async () => {
  if (process.env.ALLOW_TEST_DB_WIPE !== '1') throw new Error('Refusing to wipe tables: set ALLOW_TEST_DB_WIPE=1 and use a throwaway DB_NAME.');
  await prisma.auditLog.deleteMany();
  await prisma.contract.deleteMany(); await prisma.robotAssignment.deleteMany(); await prisma.robot.deleteMany(); await prisma.site.deleteMany();
  await prisma.tenant.updateMany({ data: { createdById: null } });
  await prisma.user.deleteMany(); await prisma.tenant.deleteMany();
  await prisma.user.create({ data: { email: 'root@r.test', name: 'Root', role: 'SUPER_ADMIN', passwordHash: await hashPassword('secret123') } });
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}/api`;
});
after(async () => { server.close(); await prisma.$disconnect(); });

let tenantId, adminId;
test('sign-ins, failed sign-ins and sign-outs are recorded', async () => {
  assert.equal((await call('root', 'POST', '/auth/admin/login', { email: 'root@r.test', password: 'nope-nope' })).status, 401);
  assert.equal((await call('root', 'POST', '/auth/admin/login', { email: 'root@r.test', password: 'secret123' })).status, 200);
  const all = await log('&hideLogins=false');
  assert.deepEqual(all.entries.map((e) => e.action), ['LOGIN', 'LOGIN_FAILED']);
  assert.equal(all.entries[0].actor.name, 'Root');
  assert.equal(all.entries[0].actor.role, 'SUPER_ADMIN');
  assert.match(all.entries[1].summary, /Wrong password for root@r.test/);
  assert.equal((await log()).entries.filter((e) => e.action === 'LOGIN').length, 0, 'sign-ins hidden by default');
});

test('tenant and user changes are recorded with what changed', async () => {
  const t = await call('root', 'POST', '/admin/tenants', { name: 'Acme', code: 'acme', admin: { name: 'Priya', email: 'priya@acme.test', password: 'secret123', sendInvite: false } });
  assert.equal(t.status, 201);
  tenantId = t.body.tenant.id; adminId = t.body.users[0].id;
  await call('root', 'PATCH', `/admin/tenants/${tenantId}`, { city: 'Pune' });
  await call('root', 'PATCH', `/admin/tenants/${tenantId}`, { city: 'Pune' }); // no change, no entry
  const u = await call('root', 'POST', `/admin/tenants/${tenantId}/users`, { name: 'Ravi', email: 'ravi@acme.test', role: 'TENANT_USER', sendInvite: true });
  await call('root', 'PATCH', `/admin/tenants/${tenantId}/users/${u.body.user.id}`, { role: 'TENANT_ADMIN' });
  await call('root', 'PATCH', `/admin/tenants/${tenantId}/users/${u.body.user.id}`, { password: 'another-pass-1' });
  await call('root', 'PATCH', `/admin/tenants/${tenantId}`, { status: 'SUSPENDED' });
  await call('root', 'PATCH', `/admin/tenants/${tenantId}`, { status: 'ACTIVE' });

  const r = await log(`&tenant=${tenantId}`);
  assert.deepEqual(r.entries.map((e) => e.action).reverse(),
    ['TENANT_CREATED', 'TENANT_UPDATED', 'USER_ADDED', 'USER_ROLE_CHANGED', 'USER_PASSWORD_SET', 'TENANT_SUSPENDED', 'TENANT_REACTIVATED']);
  const edit = r.entries.find((e) => e.action === 'TENANT_UPDATED');
  assert.deepEqual(edit.details, { city: [null, 'Pune'] });
  assert.equal(edit.tenant.name, 'Acme');
  assert.equal(r.entries.find((e) => e.action === 'USER_PASSWORD_SET').details.password, 'changed', 'never the password itself');
  assert.match(r.entries.find((e) => e.action === 'USER_ROLE_CHANGED').summary, /Made Ravi tenant admin/);
  assert.ok(!JSON.stringify(r).includes('another-pass-1'));
});

test('robot, site and contract changes are recorded, by super admins and tenant admins', async () => {
  const bulk = await call('root', 'POST', '/admin/robots/bulk', { serialNos: ['AU-1', 'AU-2'], tenantId });
  const [r1] = bulk.body.robots;
  await call('root', 'PATCH', `/admin/robots/${r1.id}`, { status: 'MAINTENANCE' });
  await call('priya', 'POST', '/auth/tenant/login', { email: 'priya@acme.test', password: 'secret123' });
  const site = await call('priya', 'POST', '/tenant/sites', { name: 'Tower A' });
  await call('priya', 'POST', '/tenant/robots/map', { robotIds: [r1.id], siteId: site.body.site.id });
  await call('root', 'POST', '/admin/contracts', { tenantId, type: 'AMC', contractNo: 'AMC-AU-1', startDate: '2026-01-01', endDate: '2026-12-31', robotIds: [r1.id] });

  const r = await log(`&tenant=${tenantId}`);
  const by = (a) => r.entries.find((e) => e.action === a);
  assert.match(by('ROBOTS_ADDED').summary, /Added 2 robots \(AU-1, AU-2\) and gave them to Acme/);
  assert.deepEqual(by('ROBOT_STATUS_CHANGED').details, { status: ['ACTIVE', 'MAINTENANCE'] });
  assert.equal(by('SITE_ADDED').actor.name, 'Priya');
  assert.match(by('ROBOTS_MAPPED').summary, /Mapped AU-1 to Tower A/);
  assert.match(by('CONTRACT_ADDED').summary, /AMC-AU-1 for Acme/);

  assert.equal((await log('&entity=SITE')).total, 2);
  assert.equal((await log('&action=ROBOTS_MAPPED')).total, 1);
  assert.equal((await log('&q=Tower')).total, 2);
  assert.ok((await log()).actions.some((a) => a.action === 'CONTRACT_ADDED'));
});

test('tenant admins see only their organisation; tenant users and others cannot read the log', async () => {
  const mine = await call('priya', 'GET', '/tenant/audit?pageSize=100');
  assert.equal(mine.status, 200);
  assert.ok(mine.body.entries.length > 5);
  assert.ok(mine.body.entries.every((e) => e.tenant?.id === tenantId));
  assert.equal((await call('priya', 'GET', '/admin/audit')).status, 403);
  await call('ravi', 'POST', '/auth/tenant/login', { email: 'ravi@acme.test', password: 'another-pass-1' });
  await call('root', 'PATCH', `/admin/tenants/${tenantId}/users/${adminId}`, { role: 'TENANT_USER' });
  // Priya is now a plain user: her open session can no longer read the log.
  assert.equal((await call('priya', 'GET', '/tenant/audit')).status, 403);
});

test('deleting records keeps their log entries readable', async () => {
  const robots = await prisma.robot.findMany({ where: { tenantId } });
  await prisma.contract.deleteMany();
  await call('root', 'POST', '/admin/robots/assign', { robotIds: robots.map((r) => r.id), tenantId: null });
  await call('priya', 'POST', '/auth/logout');
  await prisma.site.deleteMany({ where: { tenantId } });
  const d = await call('root', 'DELETE', `/admin/tenants/${tenantId}`, { confirmCode: 'acme' });
  assert.equal(d.status, 200, JSON.stringify(d.body));
  const r = await log('&hideLogins=false');
  const del = r.entries.find((e) => e.action === 'TENANT_DELETED');
  assert.match(del.summary, /Deleted tenant Acme \(acme\) with its 2 users/);
  const added = r.entries.find((e) => e.action === 'SITE_ADDED');
  assert.equal(added.actor.name, 'Priya', 'name kept after the user is gone');
  assert.equal(added.actor.id, null);
  assert.ok(r.entries.some((e) => e.action === 'LOGOUT' && e.actor.name === 'Priya'));
  assert.ok(r.entries.some((e) => e.action === 'ROBOTS_UNASSIGNED'));
});
