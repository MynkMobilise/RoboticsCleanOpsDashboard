// /api/auth: sign in, sign up, sign out, current session.

import { Router } from 'express';
import { prisma } from '../db.js';
import { checkPassword, endAllSessions, endSession, hashPassword, requireUser, sessionView, startSession } from '../auth.js';
import { conflict, forbidden, unauthorized } from '../lib/http.js';
import { changePasswordBody, forgotBody, loginBody, profileBody, setPasswordBody, signupBody, tokenBody } from '../lib/schemas.js';
import { config } from '../config.js';
import { sendMail } from '../lib/mailer.js';
import { passwordChangedEmail, welcomeEmail } from '../lib/emails.js';
import { emailResetLink, findToken } from '../lib/tokens.js';
import { badRequest } from '../lib/http.js';
import { audit, changes } from '../lib/audit.js';

export const authRouter = Router();

const BAD_LOGIN = 'Email or password is incorrect.';

async function login(req, res, { superAdmin }) {
  const { email, password } = loginBody.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email }, include: { tenant: true } });
  // Same message whether the email is unknown or the password is wrong.
  if (user && !user.passwordHash) throw unauthorized('Your account is not set up yet. Use the link in your invite email, or ask your admin to resend it.');
  if (!user || !(await checkPassword(password, user.passwordHash))) {
    await audit(req, {
      action: 'LOGIN_FAILED', entityType: 'USER', entityId: user?.id, entityLabel: email, tenantId: user?.tenantId,
      summary: user ? `Wrong password for ${email}` : `Sign-in attempt with unknown email ${email}`,
      actor: user ? { id: user.id, name: user.name, role: user.role } : { name: email },
    });
    throw unauthorized(BAD_LOGIN);
  }
  if ((user.role === 'SUPER_ADMIN') !== superAdmin) {
    throw unauthorized(superAdmin ? 'This is not a super admin account. Use tenant sign in.' : 'Super admins sign in at /admin/login.');
  }
  if (user.status !== 'ACTIVE') throw forbidden('Your account is deactivated. Contact your organisation admin.');
  if (user.tenant && user.tenant.status !== 'ACTIVE') throw forbidden('Your organisation’s access is suspended. Contact Mobilise support.');

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await startSession(req, res, user, req.body.remember !== false);
  await audit(req, { action: 'LOGIN', entityType: 'USER', entityId: user.id, entityLabel: user.email, tenantId: user.tenantId, summary: `${user.name} signed in`, actor: user });
  res.json(sessionView(user));
}

authRouter.post('/tenant/login', (req, res) => login(req, res, { superAdmin: false }));
authRouter.post('/admin/login', (req, res) => login(req, res, { superAdmin: true }));

authRouter.post('/tenant/signup', async (req, res) => {
  const b = signupBody.parse(req.body);
  if (await prisma.tenant.findUnique({ where: { code: b.workspace } })) throw conflict(`The workspace ID "${b.workspace}" is taken. Try another.`);
  if (await prisma.user.findUnique({ where: { email: b.email } })) throw conflict('An account with this email already exists. Sign in instead.');
  const tenant = await prisma.tenant.create({
    data: {
      name: b.orgName, code: b.workspace, fleetSize: b.fleetSize, contactEmail: b.email, contactPhone: b.phone,
      users: { create: { name: b.name, email: b.email, phone: b.phone, passwordHash: await hashPassword(b.password), role: 'TENANT_ADMIN' } },
    },
  });
  const admin = await prisma.user.findUnique({ where: { email: b.email } });
  await audit(req, { action: 'TENANT_SIGNED_UP', entityType: 'TENANT', entityId: tenant.id, entityLabel: tenant.name, tenantId: tenant.id, summary: `${b.name} signed up ${tenant.name} (${tenant.code})`, actor: admin });
  await sendMail({ to: b.email, ...welcomeEmail({ name: b.name, tenantName: tenant.name, code: tenant.code, url: `${config.appUrl}/login` }), template: 'welcome', userId: admin.id, tenantId: tenant.id });
  res.status(201).json({ tenant: { id: tenant.id, name: tenant.name, code: tenant.code } });
});

authRouter.post('/logout', async (req, res) => {
  const user = await endSession(req, res);
  if (user) await audit(req, { action: 'LOGOUT', entityType: 'USER', entityId: user.id, entityLabel: user.name, tenantId: user.tenantId, summary: `${user.name} signed out`, actor: user });
  res.json({});
});

authRouter.get('/me', requireUser, (req, res) => res.json(sessionView(req.user)));

// ---- my profile (any signed-in user) ---------------------------------------
const profileView = (u) => ({
  id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt,
  tenant: u.tenant ? { id: u.tenant.id, name: u.tenant.name, code: u.tenant.code } : null,
});

authRouter.get('/profile', requireUser, (req, res) => res.json({ profile: profileView(req.user) }));

/** Name and phone only; email and role are changed by an admin. */
authRouter.patch('/profile', requireUser, async (req, res) => {
  const b = profileBody.parse(req.body);
  const u = await prisma.user.update({ where: { id: req.user.id }, data: b, include: { tenant: true } });
  const diff = changes(req.user, b);
  if (Object.keys(diff).length) {
    await audit(req, { action: 'PROFILE_UPDATED', entityType: 'USER', entityId: u.id, entityLabel: u.email, tenantId: u.tenantId, details: diff, summary: `${u.name} edited their profile: ${Object.keys(diff).join(', ')}` });
  }
  res.json({ profile: profileView(u), session: sessionView(u) });
});

/** Checks the current password, signs out every other device and keeps this one signed in with a fresh session. */
authRouter.post('/password/change', requireUser, async (req, res) => {
  const { currentPassword, newPassword } = changePasswordBody.parse(req.body);
  if (!(await checkPassword(currentPassword, req.user.passwordHash))) {
    throw badRequest('Your current password is not right.', { fields: { currentPassword: 'Not right.' } });
  }
  // Keep the same "keep me signed in" choice: short sessions last at most 12 hours.
  const remember = (await prisma.userSession.findUnique({ where: { id: req.sessionId } })).expiresAt - Date.now() > 13 * 36e5;
  await prisma.$transaction([
    prisma.user.update({ where: { id: req.user.id }, data: { passwordHash: await hashPassword(newPassword) } }),
    prisma.userToken.updateMany({ where: { userId: req.user.id, usedAt: null }, data: { usedAt: new Date() } }),
    endAllSessions(req.user.id),
  ]);
  await startSession(req, res, req.user, remember);
  await audit(req, { action: 'PASSWORD_CHANGED', entityType: 'USER', entityId: req.user.id, entityLabel: req.user.email, tenantId: req.user.tenantId, summary: `${req.user.name} changed their password` });
  await sendMail({ to: req.user.email, ...passwordChangedEmail({ name: req.user.name }), template: 'password-changed', userId: req.user.id, tenantId: req.user.tenantId });
  res.json({ changed: true });
});

// ---- password links ------------------------------------------------------
const recentForgot = new Map(); // email -> time, to stop one address being flooded

/** Always answers the same way, so it cannot be used to find out which emails have accounts. */
authRouter.post('/password/forgot', async (req, res) => {
  const { email } = forgotBody.parse(req.body);
  const last = recentForgot.get(email) || 0;
  if (Date.now() - last > 60e3) {
    recentForgot.set(email, Date.now());
    if (recentForgot.size > 5000) recentForgot.clear();
    const user = await prisma.user.findUnique({ where: { email }, include: { tenant: true } });
    if (user && user.status === 'ACTIVE' && (!user.tenant || user.tenant.status === 'ACTIVE')) await emailResetLink(user);
  }
  res.json({ message: 'If an account exists for this email, a reset link is on its way.' });
});

const BAD_LINK = 'This link is invalid or has expired. Ask your admin for a new invite, or use “Forgot password” again.';

/** Lets the set-password page greet the user and say whether this is an invite or a reset. */
authRouter.post('/password/token', async (req, res) => {
  const { token } = tokenBody.parse(req.body);
  const t = await findToken(token);
  if (!t) throw badRequest(BAD_LINK);
  res.json({ purpose: t.purpose, name: t.user.name, email: t.user.email, tenant: t.user.tenant?.name || null, role: t.user.role === 'SUPER_ADMIN' ? 'superadmin' : 'tenant' });
});

authRouter.post('/password/set', async (req, res) => {
  const { token, password } = setPasswordBody.parse(req.body);
  const t = await findToken(token);
  if (!t) throw badRequest(BAD_LINK);
  if (t.user.status !== 'ACTIVE') throw forbidden('Your account is deactivated. Contact your organisation admin.');
  const hadPassword = !!t.user.passwordHash;
  await prisma.$transaction([
    prisma.user.update({ where: { id: t.userId }, data: { passwordHash: await hashPassword(password) } }),
    prisma.userToken.updateMany({ where: { userId: t.userId, usedAt: null }, data: { usedAt: new Date() } }),
    endAllSessions(t.userId),
  ]);
  await audit(req, {
    action: hadPassword ? 'PASSWORD_RESET' : 'INVITE_ACCEPTED', entityType: 'USER', entityId: t.userId, entityLabel: t.user.email, tenantId: t.user.tenantId,
    summary: hadPassword ? `${t.user.name} reset their password with an emailed link` : `${t.user.name} accepted their invite and set a password`, actor: t.user,
  });
  if (hadPassword) await sendMail({ to: t.user.email, ...passwordChangedEmail({ name: t.user.name }), template: 'password-changed', userId: t.userId, tenantId: t.user.tenantId });
  res.json({ email: t.user.email, role: t.user.role === 'SUPER_ADMIN' ? 'superadmin' : 'tenant' });
});
