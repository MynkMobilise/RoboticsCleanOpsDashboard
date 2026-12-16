// Super admin users. Wipes tables: ALLOW_TEST_DB_WIPE=1 npm test

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { outbox } from '../src/lib/mailer.js';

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

let rootId;
before(async () => {
  if (process.env.ALLOW_TEST_DB_WIPE !== '1') throw new Error('Refusing to wipe tables: set ALLOW_TEST_DB_WIPE=1 and use a throwaway DB_NAME.');
  await prisma.auditLog.deleteMany();
  await prisma.contract.deleteMany(); await prisma.robotAssignment.deleteMany(); await prisma.robot.deleteMany(); await prisma.site.deleteMany();
  await prisma.tenant.updateMany({ data: { createdById: null } });
  await prisma.user.deleteMany(); await prisma.tenant.deleteMany();
  const pw = await hashPassword('secret123');
  rootId = (await prisma.user.create({ data: { email: 'root@r.test', name: 'Root', role: 'SUPER_ADMIN', passwordHash: pw } })).id;
  await prisma.tenant.create({ data: { name: 'Acme', code: 'acme', users: { create: [{ email: 'priya@acme.test', name: 'Priya', role: 'TENANT_ADMIN', passwordHash: pw }] } } });
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}/api`;
  await call('root', 'POST', '/auth/admin/login', { email: 'root@r.test', password: 'secret123' });
  await call('priya', 'POST', '/auth/tenant/login', { email: 'priya@acme.test', password: 'secret123' });
});
after(async () => { server.close(); await prisma.$disconnect(); });

let ana;
test('a super admin invites another; the invite is a super admin one and leads to admin sign-in', async () => {
  outbox.length = 0;
  const r = await call('root', 'POST', '/admin/users', { name: 'Ana Ops', email: 'ana@mobilise.test' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  ana = r.body.user;
  assert.equal(ana.role, 'SUPER_ADMIN');
  assert.equal(ana.hasPassword, false);
  assert.equal(r.body.invite.kind, 'INVITE');
  assert.match(outbox.at(-1).subject, /super admin/);
  const token = new URL(r.body.invite.url).searchParams.get('token');
  assert.equal((await call('x', 'POST', '/auth/password/token', { token })).body.role, 'superadmin');
  assert.equal((await call('x', 'POST', '/auth/password/set', { token, password: 'ana-pass-123' })).status, 200);
  assert.equal((await call('ana', 'POST', '/auth/admin/login', { email: 'ana@mobilise.test', password: 'ana-pass-123' })).status, 200);
  assert.equal((await call('ana', 'GET', '/admin/tenants')).status, 200, 'new super admin can use the console');
  assert.equal((await call('ana', 'POST', '/auth/tenant/login', { email: 'ana@mobilise.test', password: 'ana-pass-123' })).status, 401);
});

test('list, duplicates and access', async () => {
  const l = await call('root', 'GET', '/admin/users');
  assert.deepEqual(l.body.users.map((u) => u.email).sort(), ['ana@mobilise.test', 'root@r.test']);
  assert.ok(l.body.users.every((u) => !('passwordHash' in u)));
  assert.equal(l.body.meId, rootId);
  assert.equal((await call('root', 'POST', '/admin/users', { name: 'Dup', email: 'priya@acme.test' })).status, 409);
  assert.equal((await call('root', 'POST', '/admin/users', { name: 'No access', email: 'n@m.test', sendInvite: false })).status, 400);
  assert.equal((await call('priya', 'GET', '/admin/users')).status, 403);
  const tenantUser = (await prisma.user.findUnique({ where: { email: 'priya@acme.test' } })).id;
  assert.equal((await call('root', 'PATCH', `/admin/users/${tenantUser}`, { name: 'Xavier' })).status, 404, 'tenant users are not managed here');
});

test('nobody can lock themselves out, and one active super admin always remains', async () => {
  assert.equal((await call('root', 'PATCH', `/admin/users/${rootId}`, { status: 'INACTIVE' })).status, 409);
  assert.equal((await call('root', 'DELETE', `/admin/users/${rootId}`)).status, 409);
  const off = await call('root', 'PATCH', `/admin/users/${ana.id}`, { status: 'INACTIVE' });
  assert.equal(off.status, 200);
  assert.equal((await call('ana', 'GET', '/admin/tenants')).status, 401, 'deactivation signs them out');
  // Ana is inactive, so Root is the last active one: Ana (as an admin) could not deactivate Root either.
  await prisma.user.update({ where: { id: ana.id }, data: { status: 'ACTIVE' } });
  await call('ana', 'POST', '/auth/admin/login', { email: 'ana@mobilise.test', password: 'ana-pass-123' });
  await call('root', 'PATCH', `/admin/users/${ana.id}`, { status: 'INACTIVE' });
  await prisma.user.update({ where: { id: ana.id }, data: { status: 'ACTIVE' } });
  assert.equal((await call('ana', 'POST', '/auth/admin/login', { email: 'ana@mobilise.test', password: 'ana-pass-123' })).status, 200);
  await prisma.user.update({ where: { id: rootId }, data: { status: 'INACTIVE' } });
  assert.equal((await call('ana', 'DELETE', `/admin/users/${rootId}`)).status, 200, 'an inactive one can be removed');
  const last = await call('ana', 'GET', '/admin/users');
  assert.equal(last.body.users.length, 1);
});

test('changes are in the audit log', async () => {
  const r = await call('ana', 'GET', '/admin/audit?pageSize=100&entity=USER');
  const acts = r.body.entries.map((e) => e.action);
  for (const a of ['SUPER_ADMIN_ADDED', 'INVITE_ACCEPTED', 'USER_DEACTIVATED', 'SUPER_ADMIN_REMOVED']) assert.ok(acts.includes(a), a);
});

test('email status, test email, and a repeated Create points to the tenant already made', async () => {
  const s = await call('ana', 'GET', '/admin/mail');
  assert.equal(s.status, 200);
  assert.equal(s.body.mode, 'log');
  assert.ok(!JSON.stringify(s.body).toLowerCase().includes('pass'), 'no SMTP password in the answer');
  const t = await call('ana', 'POST', '/admin/mail/test');
  assert.equal(t.body.status, 'LOGGED');
  assert.equal(t.body.to, 'ana@mobilise.test');
  assert.equal((await call('priya', 'GET', '/admin/mail')).status, 403);

  const body = { name: 'Sodexo', code: 'sodexo', admin: { name: 'Mo', email: 'mo@sodexo.test' } };
  const first = await call('ana', 'POST', '/admin/tenants', body);
  assert.equal(first.status, 201);
  const again = await call('ana', 'POST', '/admin/tenants', body);
  assert.equal(again.status, 409);
  assert.deepEqual(again.body.existing, { id: first.body.tenant.id, name: 'Sodexo' });
  const sameAdmin = await call('ana', 'POST', '/admin/tenants', { ...body, code: 'sodexo-2' });
  assert.equal(sameAdmin.status, 409);
  assert.match(sameAdmin.body.message, /mo@sodexo.test is already a user of Sodexo/);
  assert.equal(sameAdmin.body.existing.id, first.body.tenant.id);
});
