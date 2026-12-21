// /api/auth/sso: single sign-on through an OpenID Connect provider (authorization code flow with PKCE).
//
//   GET /config    what the login page needs: is SSO on, the button text, is password login hidden
//   GET /start     sends the browser to the provider (?for=tenant|admin&remember=1|0&next=/path)
//   GET /callback  the provider sends the browser back here; we sign the user in and go to <APP_URL>/sso/complete
//
// SSO only signs in people who already have a CleanOps account (matched by email the first time, then by the
// provider's subject id). Tenant, role and active/suspended checks are the same as for email + password.

import crypto from 'node:crypto';
import { Router } from 'express';
import * as oidc from 'openid-client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { startSession } from '../auth.js';
import { audit } from '../lib/audit.js';

export const ssoRouter = Router();

const sso = config.sso;
const enabled = () => !!(sso.issuer && sso.clientId);
const redirectUri = () => sso.redirectUri || `${config.appUrl}/api/auth/sso/callback`;
const COOKIE = 'cleanops_sso';
const COOKIE_OPTS = { httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/api/auth/sso' };

/** A user who cannot be signed in; the message is shown on the login page. */
class SsoError extends Error {}

// Provider settings are fetched once from <issuer>/.well-known/openid-configuration and kept.
let discovered = null;
function provider() {
  if (!discovered) {
    discovered = oidc.discovery(new URL(sso.issuer), sso.clientId, sso.clientSecret || undefined, undefined,
      sso.allowHttp ? { execute: [oidc.allowInsecureRequests] } : undefined);
    discovered.catch(() => { discovered = null; }); // try again on the next sign-in
  }
  return discovered;
}

/** For tests, after changing config.sso. */
export function resetSsoProvider() { discovered = null; }

/** Only same-site paths, so the redirect after sign-in cannot be pointed at another website. */
const safeNext = (p) => (typeof p === 'string' && /^\/(?![/\\])/.test(p) ? p.slice(0, 500) : '');
const loginPath = (forWho) => (forWho === 'admin' ? '/admin/login' : '/login');
const back = (res, forWho, message) => res.redirect(`${config.appUrl}${loginPath(forWho)}?sso_error=${encodeURIComponent(message)}`);

/** Stable id for the provider's account, short enough for the column whatever the issuer URL is. */
const subjectKey = (iss, sub) => crypto.createHash('sha256').update(`${iss}|${sub}`).digest('hex');

ssoRouter.get('/config', (req, res) => {
  res.json(enabled() ? { enabled: true, label: sso.label, only: sso.only } : { enabled: false });
});

ssoRouter.get('/start', async (req, res) => {
  const forWho = req.query.for === 'admin' ? 'admin' : 'tenant';
  if (!enabled()) return back(res, forWho, 'Single sign-on is not set up on this server.');
  let cfg;
  try { cfg = await provider(); } catch (e) {
    console.error('[sso] provider discovery failed:', e.message);
    return back(res, forWho, 'The sign-in service is not reachable right now. Try again in a minute.');
  }
  const verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const flow = { state, nonce, verifier, for: forWho, next: safeNext(req.query.next), remember: req.query.remember !== '0' };
  res.cookie(COOKIE, Buffer.from(JSON.stringify(flow)).toString('base64url'), { ...COOKIE_OPTS, maxAge: 10 * 6e4 });
  const url = oidc.buildAuthorizationUrl(cfg, {
    redirect_uri: redirectUri(), scope: sso.scope, state, nonce,
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256',
  });
  res.redirect(url.href);
});

ssoRouter.get('/callback', async (req, res) => {
  let flow = null;
  try { flow = JSON.parse(Buffer.from(req.cookies?.[COOKIE] || '', 'base64url').toString() || 'null'); } catch { /* handled below */ }
  res.clearCookie(COOKIE, COOKIE_OPTS);
  const forWho = flow?.for === 'admin' ? 'admin' : 'tenant';
  if (!enabled()) return back(res, forWho, 'Single sign-on is not set up on this server.');
  if (!flow?.state) return back(res, forWho, 'Your sign-in took too long or was started in another browser. Please try again.');
  if (req.query.error) {
    return back(res, forWho, req.query.error === 'access_denied' ? 'Sign-in was cancelled.' : `The sign-in service refused the request (${String(req.query.error).slice(0, 60)}).`);
  }

  let claims;
  try {
    const cfg = await provider();
    const here = new URL(redirectUri());
    here.search = new URL(req.originalUrl, 'http://x').search;
    const tokens = await oidc.authorizationCodeGrant(cfg, here, { pkceCodeVerifier: flow.verifier, expectedState: flow.state, expectedNonce: flow.nonce, idTokenExpected: true });
    claims = tokens.claims();
  } catch (e) {
    console.error('[sso] code exchange failed:', e.code || '', e.message);
    return back(res, forWho, 'We could not confirm your sign-in with the sign-in service. Please try again.');
  }

  try {
    const user = await findUser(claims);
    if ((user.role === 'SUPER_ADMIN') !== (forWho === 'admin')) {
      throw new SsoError(forWho === 'admin' ? 'This is not a super admin account. Use tenant sign in.' : 'Super admins sign in at /admin/login.');
    }
    if (user.status !== 'ACTIVE') throw new SsoError('Your account is deactivated. Contact your organisation admin.');
    if (user.tenant && user.tenant.status !== 'ACTIVE') throw new SsoError('Your organisation’s access is suspended. Contact Mobilise support.');

    const firstLink = !user.ssoSubject;
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), ssoSubject: subjectKey(claims.iss, claims.sub) } });
    await startSession(req, res, user, flow.remember);
    await audit(req, {
      action: 'LOGIN', entityType: 'USER', entityId: user.id, entityLabel: user.email, tenantId: user.tenantId, actor: user,
      summary: `${user.name} signed in with single sign-on${firstLink ? ' (first time, account linked)' : ''}`,
    });
    const next = flow.next ? `?next=${encodeURIComponent(flow.next)}` : '';
    return res.redirect(`${config.appUrl}/sso/complete${next}`);
  } catch (e) {
    if (!(e instanceof SsoError)) throw e;
    const email = claimEmail(claims);
    await audit(req, {
      action: 'LOGIN_FAILED', entityType: 'USER', entityId: e.user?.id, entityLabel: email || claims.sub, tenantId: e.user?.tenantId,
      summary: `Single sign-on refused for ${email || 'an account without an email'}: ${e.message}`, actor: e.user ? { id: e.user.id, name: e.user.name, role: e.user.role } : { name: email || 'SSO user' },
    });
    return back(res, forWho, e.message);
  }
});

const claimEmail = (claims) => {
  const v = claims?.[sso.emailClaim] ?? claims?.email ?? claims?.preferred_username;
  return typeof v === 'string' && v.includes('@') ? v.trim().toLowerCase() : '';
};

/** The CleanOps user for these claims: already linked by subject, else matched by email. */
async function findUser(claims) {
  const key = subjectKey(claims.iss, claims.sub);
  const linked = await prisma.user.findUnique({ where: { ssoSubject: key }, include: { tenant: true } });
  if (linked) return linked;

  const email = claimEmail(claims);
  if (!email) throw new SsoError('The sign-in service did not share your email address, so we cannot find your account.');
  if (sso.requireVerifiedEmail && claims.email_verified === false) throw new SsoError(`The sign-in service says ${email} is not verified yet.`);
  if (sso.allowedDomains.length && !sso.allowedDomains.includes(email.split('@')[1])) {
    throw new SsoError(`Single sign-on is not enabled for ${email.split('@')[1]} addresses.`);
  }
  const user = await prisma.user.findUnique({ where: { email }, include: { tenant: true } });
  if (!user) throw new SsoError(`There is no Robot Fleet Command account for ${email}. Ask your organisation admin to invite you.`);
  if (user.ssoSubject) {
    const err = new SsoError(`${email} is already linked to a different single sign-on account. Contact your admin.`);
    err.user = user;
    throw err;
  }
  return user;
}
