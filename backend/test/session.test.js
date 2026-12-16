// Super admin sign-in / sign-out against server-side sessions. Wipes tables: ALLOW_TEST_DB_WIPE=1 npm test

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

let server, base;
async function call(method, path, body, cookie) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json(), setCookie: res.headers.get('set-cookie') || '' };
}
const cookieOf = (r) => r.setCookie.split(';')[0];

before(async () => {
  if (process.env.ALLOW_TEST_DB_WIPE !== '1') throw new Error('Refusing to wipe tables: set ALLOW_TEST_DB_WIPE=1 and use a throwaway DB_NAME.');
  await prisma.contract.deleteMany(); await prisma.robotAssignment.deleteMany(); await prisma.robot.deleteMany(); await prisma.site.deleteMany();
  await prisma.tenant.updateMany({ data: { createdById: null } });
  await prisma.user.deleteMany(); await prisma.tenant.deleteMany();
  const pw = await hashPassword('rootpass1');
  await prisma.user.create({ data: { email: 'root@mobilise.test', name: 'Root', role: 'SUPER_ADMIN', passwordHash: pw } });
  await prisma.tenant.create({ data: { name: 'Acme', code: 'acme', users: { create: [{ email: 'priya@acme.test', name: 'Priya', role: 'TENANT_ADMIN', passwordHash: pw }] } } });
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}/api`;
});
after(async () => { server.close(); await prisma.$disconnect(); });

test('super admin login sets an httpOnly cookie and /me returns the profile', async () => {
  const r = await call('POST', '/auth/admin/login', { email: 'ROOT@mobilise.test', password: 'rootpass1' });
  assert.equal(r.status, 200);
  assert.equal(r.body.role, 'superadmin');
  assert.match(r.setCookie, /cleanops_session=/);
  assert.match(r.setCookie, /HttpOnly/i);
  assert.match(r.setCookie, /Max-Age=/i);
  const me = await call('GET', '/auth/me', null, cookieOf(r));
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, 'root@mobilise.test');
  assert.equal((await call('GET', '/admin/tenants', null, cookieOf(r))).status, 200);
  const row = await prisma.userSession.findFirst({ orderBy: { id: 'desc' } });
  assert.ok(!cookieOf(r).includes(row.tokenHash), 'only the hash is stored');
});

test('wrong password, unknown email and tenant accounts cannot use super admin login', async () => {
  assert.equal((await call('POST', '/auth/admin/login', { email: 'root@mobilise.test', password: 'nope1234' })).status, 401);
  assert.equal((await call('POST', '/auth/admin/login', { email: 'ghost@mobilise.test', password: 'rootpass1' })).status, 401);
  const t = await call('POST', '/auth/admin/login', { email: 'priya@acme.test', password: 'rootpass1' });
  assert.equal(t.status, 401);
  assert.match(t.body.message, /not a super admin/);
});

test('logout ends the session on the server, so the old cookie stops working', async () => {
  const r = await call('POST', '/auth/admin/login', { email: 'root@mobilise.test', password: 'rootpass1' });
  const c = cookieOf(r);
  const out = await call('POST', '/auth/logout', {}, c);
  assert.equal(out.status, 200);
  assert.match(out.setCookie, /cleanops_session=;/);
  const me = await call('GET', '/auth/me', null, c);
  assert.equal(me.status, 401);
  assert.equal((await call('GET', '/admin/tenants', null, c)).status, 401);
});

test('without "keep me signed in" the cookie is a browser-session cookie', async () => {
  const r = await call('POST', '/auth/admin/login', { email: 'root@mobilise.test', password: 'rootpass1', remember: false });
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.setCookie, /Max-Age|Expires/i);
  const s = await prisma.userSession.findFirst({ orderBy: { id: 'desc' } });
  assert.ok(s.expiresAt.getTime() - Date.now() < 13 * 36e5);
});

test('expired sessions and a forged cookie are rejected', async () => {
  const r = await call('POST', '/auth/admin/login', { email: 'root@mobilise.test', password: 'rootpass1' });
  await prisma.userSession.updateMany({ where: { revokedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const me = await call('GET', '/auth/me', null, cookieOf(r));
  assert.equal(me.status, 401);
  assert.match(me.body.message, /expired/);
  assert.equal((await call('GET', '/auth/me', null, 'cleanops_session=forged')).status, 401);
});

test('a super admin changing a user\'s password signs that user out everywhere', async () => {
  const admin = cookieOf(await call('POST', '/auth/admin/login', { email: 'root@mobilise.test', password: 'rootpass1' }));
  const priya = cookieOf(await call('POST', '/auth/tenant/login', { email: 'priya@acme.test', password: 'rootpass1' }));
  assert.equal((await call('GET', '/auth/me', null, priya)).status, 200);
  const u = await prisma.user.findUnique({ where: { email: 'priya@acme.test' } });
  assert.equal((await call('PATCH', `/admin/tenants/${u.tenantId}/users/${u.id}`, { password: 'newpass123' }, admin)).status, 200);
  assert.equal((await call('GET', '/auth/me', null, priya)).status, 401);
});
