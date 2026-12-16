// API tests against a real MySQL database. They WIPE the users and tenants tables,
// so point DB_NAME at a throwaway database and run: ALLOW_TEST_DB_WIPE=1 npm test

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { outbox } from '../src/lib/mailer.js';

let server, base, cookie = '';

async function call(method, path, body, { useCookie = true } = {}) {
  const res = await fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', ...(useCookie && cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setC = res.headers.get('set-cookie');
  if (setC && useCookie) cookie = setC.split(';')[0];
  return { status: res.status, body: await res.json() };
}

before(async () => {
  if (process.env.ALLOW_TEST_DB_WIPE !== '1') throw new Error('Refusing to wipe tables: set ALLOW_TEST_DB_WIPE=1 and use a throwaway DB_NAME.');
  await prisma.contract.deleteMany(); await prisma.robotAssignment.deleteMany(); await prisma.robot.deleteMany(); await prisma.site.deleteMany();
  await prisma.tenant.updateMany({ data: { createdById: null } });
  await prisma.user.deleteMany();
  await prisma.tenant.deleteMany();
  await prisma.user.create({ data: { email: 'root@mobilise.test', name: 'Root', role: 'SUPER_ADMIN', passwordHash: await hashPassword('rootpass1') } });
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}/api`;
});
after(async () => { server.close(); await prisma.$disconnect(); });

const admin = { name: 'Priya Sharma', email: 'Priya@Acme.test', phone: '+91 98765 43210', password: 'secret123', sendInvite: false };

test('tenant admin endpoints need a super admin session', async () => {
  assert.equal((await call('GET', '/admin/tenants', null, { useCookie: false })).status, 401);
  const wrong = await call('POST', '/auth/admin/login', { email: 'root@mobilise.test', password: 'nope' });
  assert.equal(wrong.status, 401);
  const ok = await call('POST', '/auth/admin/login', { email: 'root@mobilise.test', password: 'rootpass1' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.role, 'superadmin');
});

let tenantId, adminId;

test('create a tenant with its tenant admin', async () => {
  const r = await call('POST', '/admin/tenants', { name: 'Acme Facilities Pvt Ltd', city: 'Pune', fleetSize: '6-20', admin });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  tenantId = r.body.tenant.id;
  assert.equal(typeof tenantId, 'number');
  assert.equal(r.body.tenant.code, 'acme-facilities-pvt-ltd');
  assert.equal(r.body.tenant.contactEmail, 'priya@acme.test');
  assert.equal(r.body.users.length, 1);
  const [u] = r.body.users;
  adminId = u.id;
  assert.equal(typeof adminId, 'number');
  assert.equal(u.role, 'TENANT_ADMIN');
  assert.equal(u.email, 'priya@acme.test');
  assert.equal(u.passwordHash, undefined);
});

test('duplicate email or workspace ID is rejected, nothing half-created', async () => {
  const dupEmail = await call('POST', '/admin/tenants', { name: 'Other Co', admin: { ...admin, email: 'priya@acme.test' } });
  assert.equal(dupEmail.status, 409);
  const dupCode = await call('POST', '/admin/tenants', { name: 'Other Co', code: 'acme-facilities-pvt-ltd', admin: { ...admin, email: 'x@other.test' } });
  assert.equal(dupCode.status, 409);
  assert.equal(await prisma.tenant.count(), 1);
  const bad = await call('POST', '/admin/tenants', { name: 'X', admin: { name: 'A', email: 'bad', password: '1' } });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.fields['admin.email']);
});

let userId;

test('add users to a tenant and list them', async () => {
  const r = await call('POST', `/admin/tenants/${tenantId}/users`, { name: 'Ravi Kumar', email: 'ravi@acme.test', password: 'secret123', sendInvite: false });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  userId = r.body.user.id;
  assert.equal(r.body.user.role, 'TENANT_USER');
  const list = await call('GET', '/admin/tenants');
  assert.equal(list.body.summary.total, 1);
  assert.equal(list.body.summary.users, 2);
  assert.equal(list.body.tenants[0].userCount, 2);
  assert.equal(list.body.tenants[0].admins[0].email, 'priya@acme.test');
  const found = await call('GET', '/admin/tenants?q=pune');
  assert.equal(found.body.tenants.length, 1);
  const none = await call('GET', '/admin/tenants?status=SUSPENDED');
  assert.equal(none.body.tenants.length, 0);
});

test('the last active tenant admin cannot be demoted or deactivated', async () => {
  assert.equal((await call('PATCH', `/admin/tenants/${tenantId}/users/${adminId}`, { role: 'TENANT_USER' })).status, 409);
  assert.equal((await call('PATCH', `/admin/tenants/${tenantId}/users/${adminId}`, { status: 'INACTIVE' })).status, 409);
  // Promote Ravi first, then Priya can step down.
  assert.equal((await call('PATCH', `/admin/tenants/${tenantId}/users/${userId}`, { role: 'TENANT_ADMIN' })).status, 200);
  const r = await call('PATCH', `/admin/tenants/${tenantId}/users/${adminId}`, { role: 'TENANT_USER' });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.role, 'TENANT_USER');
});

test('tenant users sign in; suspending the tenant blocks them', async () => {
  const saved = cookie;
  const ok = await call('POST', '/auth/tenant/login', { email: 'ravi@acme.test', password: 'secret123' }, { useCookie: false });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.tenant, { id: tenantId, name: 'Acme Facilities Pvt Ltd', code: 'acme-facilities-pvt-ltd' });
  cookie = saved;
  assert.equal((await call('PATCH', `/admin/tenants/${tenantId}`, { status: 'SUSPENDED' })).status, 200);
  const blocked = await call('POST', '/auth/tenant/login', { email: 'ravi@acme.test', password: 'secret123' }, { useCookie: false });
  assert.equal(blocked.status, 403);
  cookie = saved;
});

test('tenant users cannot reach super admin endpoints', async () => {
  const saved = cookie;
  await call('PATCH', `/admin/tenants/${tenantId}`, { status: 'ACTIVE' });
  cookie = '';
  await call('POST', '/auth/tenant/login', { email: 'ravi@acme.test', password: 'secret123' });
  assert.equal((await call('GET', '/admin/tenants')).status, 403);
  cookie = saved;
});

test('unknown ids return 404', async () => {
  assert.equal((await call('GET', '/admin/tenants/99999')).status, 404);
  assert.equal((await call('GET', '/admin/tenants/abc')).status, 404);
  assert.equal((await call('PATCH', `/admin/tenants/${tenantId}/users/99999`, { name: 'Zed' })).status, 404);
});

const tokenOf = (mail) => decodeURIComponent(mail.text.match(/token=([^\s]+)/)[1]);

test('invite email: user without password gets a one-time set-password link', async () => {
  const before = outbox.length;
  const r = await call('POST', `/admin/tenants/${tenantId}/users`, { name: 'Neha Gupta', email: 'neha@acme.test' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.user.hasPassword, false);
  assert.equal(r.body.invite.kind, 'INVITE');
  assert.equal(r.body.invite.status, 'LOGGED');
  assert.equal(outbox.length, before + 1);
  const mail = outbox.at(-1);
  assert.equal(mail.to, 'neha@acme.test');
  assert.match(mail.subject, /invited to Acme Facilities/);

  // cannot sign in before setting a password
  const early = await call('POST', '/auth/tenant/login', { email: 'neha@acme.test', password: 'anything1' }, { useCookie: false });
  assert.equal(early.status, 401);
  assert.match(early.body.message, /invite/);

  const token = tokenOf(mail);
  const info = await call('POST', '/auth/password/token', { token }, { useCookie: false });
  assert.equal(info.status, 200);
  assert.equal(info.body.purpose, 'INVITE');
  assert.equal(info.body.tenant, 'Acme Facilities Pvt Ltd');
  assert.equal((await call('POST', '/auth/password/set', { token, password: 'short' }, { useCookie: false })).status, 400);
  assert.equal((await call('POST', '/auth/password/set', { token, password: 'newpass123' }, { useCookie: false })).status, 200);
  assert.equal((await call('POST', '/auth/password/set', { token, password: 'again12345' }, { useCookie: false })).status, 400, 'token is single-use');
  assert.equal((await call('POST', '/auth/tenant/login', { email: 'neha@acme.test', password: 'newpass123' }, { useCookie: false })).status, 200);

  const logs = await call('GET', `/admin/tenants/${tenantId}/emails`);
  assert.ok(logs.body.emails.some((e) => e.toEmail === 'neha@acme.test' && e.template === 'invite'));
});

test('a user needs an invite or a temporary password', async () => {
  const r = await call('POST', `/admin/tenants/${tenantId}/users`, { name: 'No Access', email: 'none@acme.test', sendInvite: false });
  assert.equal(r.status, 400);
  assert.ok(r.body.fields.password);
});

test('resend link: a newer link retires the older one', async () => {
  const neha = (await prisma.user.findUnique({ where: { email: 'neha@acme.test' } })).id;
  await call('POST', `/admin/tenants/${tenantId}/users/${neha}/email-link`);
  const first = tokenOf(outbox.at(-1));
  const r = await call('POST', `/admin/tenants/${tenantId}/users/${neha}/email-link`);
  assert.equal(r.body.invite.kind, 'RESET');
  const second = tokenOf(outbox.at(-1));
  assert.equal((await call('POST', '/auth/password/token', { token: first }, { useCookie: false })).status, 400);
  assert.equal((await call('POST', '/auth/password/token', { token: second }, { useCookie: false })).status, 200);
});

test('forgot password answers the same for unknown emails and sends a reset link for real ones', async () => {
  const n = outbox.length;
  const unknown = await call('POST', '/auth/password/forgot', { email: 'nobody@nowhere.test' }, { useCookie: false });
  assert.equal(unknown.status, 200);
  assert.equal(outbox.length, n);
  const real = await call('POST', '/auth/password/forgot', { email: 'ravi@acme.test' }, { useCookie: false });
  assert.equal(real.status, 200);
  assert.deepEqual(real.body, unknown.body);
  assert.equal(outbox.at(-1).to, 'ravi@acme.test');
  const token = tokenOf(outbox.at(-1));
  assert.equal((await call('POST', '/auth/password/set', { token, password: 'changed123' }, { useCookie: false })).status, 200);
  assert.match(outbox.at(-1).subject, /password was changed/);
  assert.equal((await call('POST', '/auth/tenant/login', { email: 'ravi@acme.test', password: 'changed123' }, { useCookie: false })).status, 200);
});

test('edit a user\'s name, email and phone', async () => {
  const u = await prisma.user.findUnique({ where: { email: 'neha@acme.test' } });
  const r = await call('PATCH', `/admin/tenants/${tenantId}/users/${u.id}`, { name: 'Neha G', email: 'NEHA.G@acme.test', phone: '' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.user.email, 'neha.g@acme.test');
  assert.equal(r.body.user.phone, null);
  assert.equal((await call('PATCH', `/admin/tenants/${tenantId}/users/${u.id}`, { email: 'ravi@acme.test' })).status, 409);
});

test('remove a user, but never the last active admin', async () => {
  const admins = await prisma.user.findMany({ where: { tenantId, role: 'TENANT_ADMIN', status: 'ACTIVE' } });
  assert.equal(admins.length, 1);
  assert.equal((await call('DELETE', `/admin/tenants/${tenantId}/users/${admins[0].id}`)).status, 409);
  const u = await prisma.user.findUnique({ where: { email: 'neha.g@acme.test' } });
  assert.equal((await call('DELETE', `/admin/tenants/${tenantId}/users/${u.id}`)).status, 200);
  assert.equal(await prisma.user.count({ where: { id: u.id } }), 0);
  const logs = await call('GET', `/admin/tenants/${tenantId}/emails`);
  assert.ok(logs.body.emails.some((e) => e.toEmail === 'neha@acme.test'), 'email history is kept');
});

test('tenant list pages', async () => {
  for (const n of [1, 2, 3]) await call('POST', '/admin/tenants', { name: `Page Co ${n}`, admin: { name: `Admin ${n}`, email: `a${n}@page.test`, password: 'secret123', sendInvite: false } });
  const p = await call('GET', '/admin/tenants?pageSize=2&page=2');
  assert.equal(p.body.total, 4);
  assert.equal(p.body.tenants.length, 2);
  assert.equal(p.body.page, 2);
});

test('tenant options list every tenant for dropdowns', async () => {
  const r = await call('GET', '/admin/tenants/options');
  assert.equal(r.status, 200);
  assert.equal(r.body.tenants.length, 4);
  assert.deepEqual(Object.keys(r.body.tenants[0]).sort(), ['code', 'id', 'name', 'status']);
});
