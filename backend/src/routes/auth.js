// /api/auth: sign in, sign up, sign out, current session.

import { Router } from 'express';
import { prisma } from '../db.js';
import { checkPassword, clearSessionCookie, hashPassword, requireUser, sessionView, setSessionCookie } from '../auth.js';
import { conflict, forbidden, unauthorized } from '../lib/http.js';
import { loginBody, signupBody } from '../lib/schemas.js';

export const authRouter = Router();

const BAD_LOGIN = 'Email or password is incorrect.';

async function login(req, res, { superAdmin }) {
  const { email, password } = loginBody.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email }, include: { tenant: true } });
  // Same message whether the email is unknown or the password is wrong.
  if (!user || !(await checkPassword(password, user.passwordHash))) throw unauthorized(BAD_LOGIN);
  if ((user.role === 'SUPER_ADMIN') !== superAdmin) {
    throw unauthorized(superAdmin ? 'This is not a super admin account. Use tenant sign in.' : 'Super admins sign in at /admin/login.');
  }
  if (user.status !== 'ACTIVE') throw forbidden('Your account is deactivated. Contact your organisation admin.');
  if (user.tenant && user.tenant.status !== 'ACTIVE') throw forbidden('Your organisation’s access is suspended. Contact Mobilise support.');

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  setSessionCookie(res, user, req.body.remember !== false);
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
  res.status(201).json({ tenant: { id: tenant.id, name: tenant.name, code: tenant.code } });
});

authRouter.post('/logout', (req, res) => { clearSessionCookie(res); res.json({}); });

authRouter.get('/me', requireUser, (req, res) => res.json(sessionView(req.user)));
