// Single sign-on (OpenID Connect) against a small in-process identity provider. Wipes tables: ALLOW_TEST_DB_WIPE=1 npm test

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { resetSsoProvider } from '../src/routes/sso.js';

let app, idp, base, issuer;
const idpState = { claims: {}, codes: new Map() };

/** Minimal OIDC provider: discovery, JWKS, an /authorize that approves at once, and /token with PKCE. */
async function startIdp() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const a = express();
  a.use(express.urlencoded({ extended: false }));
  a.get('/.well-known/openid-configuration', (req, res) => res.json({
    issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`,
    response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
    code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
  }));
  a.get('/jwks', (req, res) => res.json({ keys: [jwk] }));
  a.get('/authorize', (req, res) => {
    const q = req.query;
    if (idpState.deny) return res.redirect(`${q.redirect_uri}?error=access_denied&state=${q.state}`);
    const code = crypto.randomBytes(8).toString('hex');
    idpState.codes.set(code, { nonce: q.nonce, challenge: q.code_challenge, redirect: q.redirect_uri, claims: idpState.claims });
    res.redirect(`${q.redirect_uri}?code=${code}&state=${q.state}`);
  });
  a.post('/token', async (req, res) => {
    const c = idpState.codes.get(req.body.code);
    idpState.codes.delete(req.body.code);
    const auth = req.body.client_id ? `${req.body.client_id}:${req.body.client_secret}` // client_secret_post
      : Buffer.from((req.get('authorization') || '').replace(/^Basic /, ''), 'base64').toString(); // client_secret_basic
    const challenge = crypto.createHash('sha256').update(req.body.code_verifier || '').digest('base64url');
    if (!c || auth !== 'cleanops:s3cret' || challenge !== c.challenge || req.body.redirect_uri !== c.redirect) return res.status(400).json({ error: 'invalid_grant' });
    const idToken = await new SignJWT({ nonce: c.nonce, ...c.claims }).setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer).setAudience('cleanops').setIssuedAt().setExpirationTime('5m').setSubject(c.claims.sub).sign(privateKey);
    res.json({ access_token: 'at', token_type: 'Bearer', expires_in: 300, id_token: idToken });
  });
  return a.listen(0);
}

const get = (url, cookie) => fetch(url, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
const cookiesOf = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !/=$/.test(c)).join('; ');

/** Runs the whole browser round trip and returns where it ends plus the session cookie. */
async function ssoLogin(claims, { forWho = 'tenant', next } = {}) {
  idpState.claims = claims;
  const start = await get(`${base}/api/auth/sso/start?for=${forWho}${next ? `&next=${encodeURIComponent(next)}` : ''}`);
  assert.equal(start.status, 302);
  const flowCookie = cookiesOf(start);
  const atIdp = await get(start.headers.get('location'));
  const cb = await get(atIdp.headers.get('location'), flowCookie);
  assert.equal(cb.status, 302);
  return { location: cb.headers.get('location'), cookie: cookiesOf(cb) };
}

before(async () => {
  if (process.env.ALLOW_TEST_DB_WIPE !== '1') throw new Error('Refusing to wipe tables: set ALLOW_TEST_DB_WIPE=1 and use a throwaway DB_NAME.');
  idp = await startIdp();
  issuer = `http://localhost:${idp.address().port}`;
  app = createApp().listen(0);
  base = `http://localhost:${app.address().port}`;
  config.appUrl = base;
  Object.assign(config.sso, { issuer, clientId: 'cleanops', clientSecret: 's3cret', allowHttp: true, label: 'Sign in with Mobilise One' });
  resetSsoProvider();
});
after(async () => { app.close(); idp.close(); await prisma.$disconnect(); });

beforeEach(async () => {
  idpState.deny = false;
  config.sso.allowedDomains = [];
  await prisma.contract.deleteMany(); await prisma.robotAssignment.deleteMany(); await prisma.robot.deleteMany(); await prisma.site.deleteMany();
  await prisma.tenant.updateMany({ data: { createdById: null } });
  await prisma.user.deleteMany(); await prisma.tenant.deleteMany();
  await prisma.user.create({ data: { email: 'root@mobilise.test', name: 'Root', role: 'SUPER_ADMIN', passwordHash: 'x' } });
  await prisma.tenant.create({ data: { name: 'Acme', code: 'acme', users: { create: [
    { email: 'priya@acme.test', name: 'Priya', role: 'TENANT_ADMIN', passwordHash: 'x' },
    { email: 'new@acme.test', name: 'Newbie', role: 'TENANT_USER' }, // invited, no password yet
  ] } } });
});

test('config says SSO is on and gives the button label', async () => {
  const r = await (await fetch(`${base}/api/auth/sso/config`)).json();
  assert.deepEqual(r, { enabled: true, label: 'Sign in with Mobilise One', only: false });
});

test('a tenant user signs in through the provider, is linked by email, and gets a working session', async () => {
  const r = await ssoLogin({ sub: 'u-1', email: 'Priya@Acme.test', email_verified: true }, { next: '/reports' });
  assert.equal(r.location, `${base}/sso/complete?next=${encodeURIComponent('/reports')}`);
  const me = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: r.cookie } })).json();
  assert.equal(me.user.email, 'priya@acme.test');
  assert.equal(me.tenant.code, 'acme');
  const u = await prisma.user.findUnique({ where: { email: 'priya@acme.test' } });
  assert.match(u.ssoSubject, /^[0-9a-f]{64}$/);
  assert.ok(u.lastLoginAt);
  const log = await prisma.auditLog.findFirst({ where: { action: 'LOGIN' }, orderBy: { id: 'desc' } });
  assert.match(log.summary, /single sign-on \(first time, account linked\)/);

  // Next time the provider's subject finds the account even if the email there changed.
  const again = await ssoLogin({ sub: 'u-1', email: 'priya.k@acme.test' });
  assert.match(again.location, /\/sso\/complete$/);
});

test('an invited user without a password can sign in with SSO', async () => {
  const r = await ssoLogin({ sub: 'u-2', email: 'new@acme.test' });
  assert.match(r.location, /\/sso\/complete$/);
});

test('unknown emails, unverified emails, other domains and missing emails are refused with a message', async () => {
  const failedBefore = await prisma.auditLog.count({ where: { action: 'LOGIN_FAILED' } });
  let r = await ssoLogin({ sub: 'u-3', email: 'ghost@acme.test' });
  assert.match(decodeURIComponent(r.location), /\/login\?sso_error=There is no Robot Fleet Command account for ghost@acme.test/);
  assert.equal(r.cookie, '');
  r = await ssoLogin({ sub: 'u-4', email: 'priya@acme.test', email_verified: false });
  assert.match(decodeURIComponent(r.location), /not verified/);
  r = await ssoLogin({ sub: 'u-5' });
  assert.match(decodeURIComponent(r.location), /did not share your email/);
  config.sso.allowedDomains = ['mobilise.test'];
  r = await ssoLogin({ sub: 'u-6', email: 'priya@acme.test' });
  assert.match(decodeURIComponent(r.location), /not enabled for acme.test/);
  assert.equal(await prisma.auditLog.count({ where: { action: 'LOGIN_FAILED' } }) - failedBefore, 4);
});

test('roles and status are checked like password login', async () => {
  let r = await ssoLogin({ sub: 'u-7', email: 'priya@acme.test' }, { forWho: 'admin' });
  assert.match(decodeURIComponent(r.location), /\/admin\/login\?sso_error=This is not a super admin account/);
  r = await ssoLogin({ sub: 'u-8', email: 'root@mobilise.test' }, { forWho: 'admin' });
  assert.match(r.location, /\/sso\/complete$/);
  await prisma.tenant.update({ where: { code: 'acme' }, data: { status: 'SUSPENDED' } });
  r = await ssoLogin({ sub: 'u-9', email: 'priya@acme.test' });
  assert.match(decodeURIComponent(r.location), /suspended/);
});

test('an account already linked to another provider identity is not taken over', async () => {
  await ssoLogin({ sub: 'u-10', email: 'priya@acme.test' });
  const r = await ssoLogin({ sub: 'someone-else', email: 'priya@acme.test' });
  assert.match(decodeURIComponent(r.location), /already linked to a different single sign-on account/);
});

test('cancelled sign-in, a missing flow cookie and outside "next" paths are handled', async () => {
  idpState.deny = true;
  let r = await ssoLogin({ sub: 'u-11', email: 'priya@acme.test' });
  assert.match(decodeURIComponent(r.location), /Sign-in was cancelled/);
  idpState.deny = false;

  const noCookie = await get(`${base}/api/auth/sso/callback?code=abc&state=xyz`);
  assert.match(decodeURIComponent(noCookie.headers.get('location')), /took too long or was started in another browser/);

  r = await ssoLogin({ sub: 'u-12', email: 'priya@acme.test' }, { next: '//evil.example/x' });
  assert.equal(r.location, `${base}/sso/complete`);
});
