// Server-side sessions and role guards.
// Login creates a row in user_sessions and sets an httpOnly cookie with a random token (only its hash is stored).
// Every request looks the session up, so logout, password changes, deactivation and suspension take effect at once.

import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { prisma } from './db.js';
import { forbidden, unauthorized } from './lib/http.js';

export const hashPassword = (pw) => bcrypt.hash(pw, 10);
export const checkPassword = (pw, hash) => bcrypt.compare(pw, hash);

const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');
const COOKIE = { httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/' };
const SHORT_HOURS = 12; // "Keep me signed in" unticked: browser-session cookie, server session ends after 12 h

export async function startSession(req, res, user, remember = true) {
  const token = crypto.randomBytes(32).toString('base64url');
  const ms = remember ? config.sessionDays * 864e5 : SHORT_HOURS * 36e5;
  await prisma.userSession.create({
    data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ms), ip: (req.ip || '').slice(0, 45) || null, userAgent: (req.get('user-agent') || '').slice(0, 255) || null },
  });
  res.cookie(config.cookieName, token, { ...COOKIE, ...(remember ? { maxAge: ms } : {}) });
}

export const clearSessionCookie = (res) => res.clearCookie(config.cookieName, { path: '/' });

/** Ends the session in this request's cookie, if any. */
/** Ends the current session. Returns its user ({ id, name, role, tenantId }) when it was still open, else null. */
export async function endSession(req, res) {
  const token = req.cookies?.[config.cookieName];
  let user = null;
  if (token) {
    const s = await prisma.userSession.findFirst({ where: { tokenHash: sha256(token), revokedAt: null }, include: { user: { select: { id: true, name: true, role: true, tenantId: true } } } });
    if (s) { await prisma.userSession.update({ where: { id: s.id }, data: { revokedAt: new Date() } }); user = s.user; }
  }
  clearSessionCookie(res);
  return user;
}

/** Signs a user out everywhere (password change, deactivation). */
export const endAllSessions = (userId, db = prisma) => db.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });

/** The JSON the frontend keeps as its session profile. */
export function sessionView(user) {
  return {
    role: user.role === 'SUPER_ADMIN' ? 'superadmin' : 'tenant',
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    tenant: user.tenant ? { id: user.tenant.id, name: user.tenant.name, code: user.tenant.code } : null,
  };
}

const EXPIRED = 'Your session has expired. Please sign in again.';

/** Loads req.user from the session cookie. Rejects missing, expired, signed-out, inactive or suspended accounts. */
export async function requireUser(req, res, next) {
  const token = req.cookies?.[config.cookieName];
  if (!token) throw unauthorized();
  const s = await prisma.userSession.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { include: { tenant: true } } } });
  const user = s?.user;
  if (!s || s.revokedAt || s.expiresAt < new Date() || !user || user.status !== 'ACTIVE' || (user.tenant && user.tenant.status !== 'ACTIVE')) {
    clearSessionCookie(res);
    throw unauthorized(s ? EXPIRED : undefined);
  }
  if (Date.now() - s.lastSeenAt.getTime() > 5 * 6e4) {
    prisma.userSession.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }
  req.user = user;
  req.sessionId = s.id;
  next();
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) throw forbidden();
  next();
};
