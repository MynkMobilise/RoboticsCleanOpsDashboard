// Tenant admin's Team page and everyone's own profile. Wipes users, tenants and related tables:
// ALLOW_TEST_DB_WIPE=1 npm test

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
const login = (who, email, password = 'secret123') => call(who, 'POST', '/auth/tenant/login', { email, password });

let acme, beta, priyaId;
before(async () => {
  if (process.env.ALLOW_TEST_DB_WIPE !== '1') throw new Error('Refusing to wipe tables: set ALLOW_TEST_DB_WIPE=1 and use a throwaway DB_NAME.');
  await prisma.contract.deleteMany(); await prisma.robotAssignment.deleteMany(); await prisma.robot.deleteMany(); await prisma.site.deleteMany();
  await prisma.tenant.updateMany({ data: { createdById: null } });
  await prisma.user.deleteMany(); await prisma.tenant.deleteMany();
  const pw = await hashPassword('secret123');
  acme = await prisma.tenant.create({ data: { name: 'Acme', code: 'acme', users: { create: [
    { email: 'priya@acme.test', name: 'Priya', role: 'TENANT_ADMIN', passwordHash: pw },
    { email: 'ravi@acme.test', name: 'Ravi', role: 'TENANT_USER', passwordHash: pw },
  ] } } });
  beta = await prisma.tenant.create({ data: { name: 'Beta', code: 'beta', users: { create: [{ email: 'bo@beta.test', name: 'Bo', role: 'TENANT_ADMIN', passwordHash: pw }] } } });
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}/api`;
  await login('priya', 'priya@acme.test'); await login('ravi', 'ravi@acme.test'); await login('bo', 'bo@beta.test');
  priyaId = (await prisma.user.findUnique({ where: { email: 'priya@acme.test' } })).id;
});
after(async () => { server.close(); await prisma.$disconnect(); });

let newId;

test('only tenant admins can use the team page, and only for their own organisation', async () => {
  assert.equal((await call('ravi', 'GET', '/tenant/team')).status, 403);
  const t = await call('priya', 'GET', '/tenant/team');
  assert.equal(t.status, 200);
  assert.deepEqual(t.body.users.map((u) => [u.name, u.role]), [['Priya', 'TENANT_ADMIN'], ['Ravi', 'TENANT_USER']]);
  assert.equal(t.body.meId, priyaId);
  assert.equal('passwordHash' in t.body.users[0], false);
  assert.deepEqual((await call('bo', 'GET', '/tenant/team')).body.users.map((u) => u.name), ['Bo']);
});

test('tenant admin invites a user, resends the link, changes role and deactivates', async () => {
  const r = await call('priya', 'POST', '/tenant/team', { name: 'Neha Gupta', email: 'Neha@Acme.test', role: 'TENANT_USER' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  newId = r.body.user.id;
  assert.equal(r.body.user.tenantId, acme.id);
  assert.equal(r.body.user.hasPassword, false);
  assert.equal(r.body.invite.kind, 'INVITE');
  assert.match(r.body.invite.url, /set-password\?token=/);
  assert.equal((await call('priya', 'POST', '/tenant/team', { name: 'Dup', email: 'neha@acme.test' })).status, 409);
  assert.equal((await call('priya', 'POST', '/tenant/team', { name: 'Bo again', email: 'bo@beta.test' })).status, 409, 'emails are unique across tenants');

  assert.equal((await call('priya', 'POST', `/tenant/team/${newId}/email-link`)).status, 200);
  const up = await call('priya', 'PATCH', `/tenant/team/${newId}`, { role: 'TENANT_ADMIN', phone: '+91 99999 11111' });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal(up.body.user.role, 'TENANT_ADMIN');
  const off = await call('priya', 'PATCH', `/tenant/team/${newId}`, { status: 'INACTIVE' });
  assert.equal(off.body.user.status, 'INACTIVE');
  assert.equal((await call('priya', 'POST', `/tenant/team/${newId}/email-link`)).status, 409, 'no links for deactivated users');

  const log = await prisma.auditLog.findMany({ where: { tenantId: acme.id, entityId: newId }, orderBy: { id: 'asc' } });
  assert.deepEqual(log.map((l) => l.action), ['USER_ADDED', 'USER_LINK_SENT', 'USER_ROLE_CHANGED', 'USER_DEACTIVATED']);
});

test('tenant admins cannot demote, deactivate or remove themselves, or touch other tenants', async () => {
  assert.equal((await call('priya', 'PATCH', `/tenant/team/${priyaId}`, { role: 'TENANT_USER' })).status, 409);
  assert.equal((await call('priya', 'PATCH', `/tenant/team/${priyaId}`, { status: 'INACTIVE' })).status, 409);
  assert.equal((await call('priya', 'PATCH', `/tenant/team/${priyaId}`, { password: 'another123' })).status, 409);
  assert.equal((await call('priya', 'DELETE', `/tenant/team/${priyaId}`)).status, 409);
  assert.equal((await call('priya', 'PATCH', `/tenant/team/${priyaId}`, { name: 'Priya Sharma' })).status, 200, 'own name is fine');
  assert.equal((await call('bo', 'PATCH', `/tenant/team/${newId}`, { status: 'ACTIVE' })).status, 404);
  assert.equal((await call('bo', 'DELETE', `/tenant/team/${newId}`)).status, 404);
});

test('removing a user, and a deactivated user is signed out at once', async () => {
  const ravi = await prisma.user.findUnique({ where: { email: 'ravi@acme.test' } });
  assert.equal((await call('ravi', 'GET', '/tenant/sites')).status, 200);
  await call('priya', 'PATCH', `/tenant/team/${ravi.id}`, { status: 'INACTIVE' });
  assert.equal((await call('ravi', 'GET', '/tenant/sites')).status, 401);
  await call('priya', 'PATCH', `/tenant/team/${ravi.id}`, { status: 'ACTIVE' });
  assert.equal((await call('priya', 'DELETE', `/tenant/team/${newId}`)).status, 200);
  assert.equal(await prisma.user.count({ where: { id: newId } }), 0);
});

test('everyone can edit their own name and phone, but not email or role', async () => {
  await login('ravi', 'ravi@acme.test');
  const p = await call('ravi', 'GET', '/auth/profile');
  assert.equal(p.status, 200);
  assert.equal(p.body.profile.email, 'ravi@acme.test');
  assert.equal(p.body.profile.tenant.name, 'Acme');
  const up = await call('ravi', 'PATCH', '/auth/profile', { name: 'Ravi Kumar', phone: '+91 98111 22222', email: 'x@y.test', role: 'TENANT_ADMIN' });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.deepEqual([up.body.profile.name, up.body.profile.phone, up.body.profile.email, up.body.profile.role], ['Ravi Kumar', '+91 98111 22222', 'ravi@acme.test', 'TENANT_USER']);
  assert.equal(up.body.session.user.name, 'Ravi Kumar');
  assert.equal((await call('ravi', 'PATCH', '/auth/profile', { name: 'R' })).status, 400);
  assert.equal((await call('ravi', 'PATCH', '/auth/profile', { phone: '' })).body.profile.phone, null);
});

test('changing your password checks the old one, keeps you signed in and signs out other devices', async () => {
  await login('ravi2', 'ravi@acme.test');
  assert.equal((await call('ravi', 'POST', '/auth/password/change', { currentPassword: 'wrong', newPassword: 'newpass123' })).status, 400);
  assert.equal((await call('ravi', 'POST', '/auth/password/change', { currentPassword: 'secret123', newPassword: 'short' })).status, 400);
  assert.equal((await call('ravi', 'POST', '/auth/password/change', { currentPassword: 'secret123', newPassword: 'secret123' })).status, 400);
  const ok = await call('ravi', 'POST', '/auth/password/change', { currentPassword: 'secret123', newPassword: 'newpass123' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await call('ravi', 'GET', '/auth/me')).status, 200, 'this device stays signed in');
  assert.equal((await call('ravi2', 'GET', '/auth/me')).status, 401, 'other devices are signed out');
  assert.equal((await login('x', 'ravi@acme.test', 'secret123')).status, 401);
  assert.equal((await login('x', 'ravi@acme.test', 'newpass123')).status, 200);
  assert.equal(await prisma.auditLog.count({ where: { action: 'PASSWORD_CHANGED' } }), 1);
  void beta;
});
