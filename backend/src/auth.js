// Session cookie (signed JWT holding the user id) and role guards.

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { prisma } from './db.js';
import { forbidden, unauthorized } from './lib/http.js';

export const hashPassword = (pw) => bcrypt.hash(pw, 10);
export const checkPassword = (pw, hash) => bcrypt.compare(pw, hash);

export function setSessionCookie(res, user, remember = true) {
  const token = jwt.sign({ sub: String(user.id) }, config.jwtSecret, { expiresIn: `${config.sessionDays}d` });
  res.cookie(config.cookieName, token, {
    httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/',
    ...(remember ? { maxAge: config.sessionDays * 864e5 } : {}),
  });
}

export const clearSessionCookie = (res) => res.clearCookie(config.cookieName, { path: '/' });

/** The JSON the frontend keeps as its session profile. */
export function sessionView(user) {
  return {
    role: user.role === 'SUPER_ADMIN' ? 'superadmin' : 'tenant',
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    tenant: user.tenant ? { id: user.tenant.id, name: user.tenant.name, code: user.tenant.code } : null,
  };
}

/** Loads req.user from the cookie. Rejects missing, expired, inactive or suspended accounts. */
export async function requireUser(req, res, next) {
  const token = req.cookies?.[config.cookieName];
  if (!token) throw unauthorized();
  let id;
  try { id = Number(jwt.verify(token, config.jwtSecret).sub); } catch { throw unauthorized('Your session has expired. Please sign in again.'); }
  const user = await prisma.user.findUnique({ where: { id }, include: { tenant: true } });
  if (!user || user.status !== 'ACTIVE' || (user.tenant && user.tenant.status !== 'ACTIVE')) {
    clearSessionCookie(res);
    throw unauthorized();
  }
  req.user = user;
  next();
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) throw forbidden();
  next();
};
