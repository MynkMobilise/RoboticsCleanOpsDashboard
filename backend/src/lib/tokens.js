// One-time invite / reset links. The raw token goes in the email; only its SHA-256 hash is stored.

import crypto from 'node:crypto';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { sendMail } from './mailer.js';
import { inviteEmail, resetEmail } from './emails.js';

export const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

/** Creates a fresh token for the user, retiring older unused ones of the same purpose. */
export async function issueToken(userId, purpose, ms, db = prisma) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.userToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: new Date() } });
  await db.userToken.create({ data: { userId, purpose, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + ms) } });
  return token;
}

export const linkFor = (token) => `${config.appUrl}/set-password?token=${encodeURIComponent(token)}`;

/**
 * Emails an invite (no password yet) or a reset link (has a password) to a tenant user.
 * Returns { kind, status, error, url } so the super admin can copy the link if the email fails.
 */
export async function emailAccessLink(user, tenant) {
  const kind = user.passwordHash ? 'RESET' : 'INVITE';
  // Links sent by an admin last as long as invites; self-service "forgot password" links are short.
  const url = linkFor(await issueToken(user.id, kind, config.inviteHours * 36e5));
  const mail = kind === 'INVITE'
    ? inviteEmail({ name: user.name, tenantName: tenant?.name || 'Robot Fleet Command', role: user.role, url, hours: config.inviteHours })
    : resetEmail({ name: user.name, url, expires: `${config.inviteHours} hours`, byAdmin: true });
  const r = await sendMail({ to: user.email, ...mail, template: kind === 'INVITE' ? 'invite' : 'reset', userId: user.id, tenantId: user.tenantId });
  return { kind, ...r, url };
}

/** Finds a usable token; throws nothing, returns null when unknown, used or expired. */
export async function findToken(token) {
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const t = await prisma.userToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: { include: { tenant: true } } } });
  if (!t || t.usedAt || t.expiresAt < new Date()) return null;
  return t;
}

/** Self-service "forgot password": short-lived reset link. */
export async function emailResetLink(user) {
  const url = linkFor(await issueToken(user.id, 'RESET', config.resetMinutes * 6e4));
  return sendMail({ to: user.email, ...resetEmail({ name: user.name, url, expires: `${config.resetMinutes} minutes` }), template: 'reset', userId: user.id, tenantId: user.tenantId });
}
