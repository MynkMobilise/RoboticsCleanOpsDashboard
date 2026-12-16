// /api/admin/users: the super admins themselves (Mobilise staff). Any super admin can add, edit or remove another.
// Guards: you cannot deactivate or remove yourself, and at least one active super admin always remains.

import { Router } from 'express';
import { prisma } from '../db.js';
import { endAllSessions, hashPassword, requireRole, requireUser } from '../auth.js';
import { conflict, intParam, notFound } from '../lib/http.js';
import { emailAccessLink } from '../lib/tokens.js';
import { audit, changes } from '../lib/audit.js';
import { superAdminCreateBody, superAdminUpdateBody } from '../lib/schemas.js';

export const adminUsersRouter = Router();
adminUsersRouter.use(requireUser, requireRole('SUPER_ADMIN'));

const FIELDS = { id: true, name: true, email: true, phone: true, role: true, status: true, lastLoginAt: true, createdAt: true, updatedAt: true, passwordHash: true };
const view = ({ passwordHash, ...u }) => ({ ...u, hasPassword: !!passwordHash });
const inviteView = (r) => (r ? { kind: r.kind, status: r.status, error: r.error, url: r.url } : null);

async function emailFree(email, exceptId = 0, db = prisma) {
  const u = await db.user.findUnique({ where: { email } });
  if (u && u.id !== exceptId) throw conflict('A user with this email already exists.', { fields: { email: 'Already in use.' } });
}
async function load(id, db = prisma) {
  const u = await db.user.findFirst({ where: { id, role: 'SUPER_ADMIN' }, select: FIELDS });
  if (!u) throw notFound('Super admin not found.');
  return u;
}
async function assertAnotherActive(id, db) {
  const others = await db.user.count({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE', NOT: { id } } });
  if (!others) throw conflict('This is the only active super admin. Add or activate another one first.');
}

adminUsersRouter.get('/', async (req, res) => {
  const users = await prisma.user.findMany({ where: { role: 'SUPER_ADMIN' }, select: FIELDS, orderBy: [{ status: 'asc' }, { name: 'asc' }] });
  res.json({ users: users.map(view), meId: req.user.id });
});

adminUsersRouter.post('/', async (req, res) => {
  const b = superAdminCreateBody.parse(req.body);
  await emailFree(b.email);
  const u = await prisma.user.create({
    data: { name: b.name, email: b.email, phone: b.phone, role: 'SUPER_ADMIN', tenantId: null, passwordHash: b.password ? await hashPassword(b.password) : null },
    select: FIELDS,
  });
  const invite = b.sendInvite ? await emailAccessLink(u, null) : null;
  await audit(req, { action: 'SUPER_ADMIN_ADDED', entityType: 'USER', entityId: u.id, entityLabel: u.email, summary: `Added super admin ${u.name} <${u.email}>${invite ? ', invite emailed' : ', temporary password set'}` });
  res.status(201).json({ user: view(u), invite: inviteView(invite) });
});

adminUsersRouter.patch('/:userId', async (req, res) => {
  const id = intParam(req.params.userId, 'user');
  const { password, ...b } = superAdminUpdateBody.parse(req.body);
  let before;
  const u = await prisma.$transaction(async (db) => {
    const cur = await load(id, db);
    before = cur;
    if (b.email && b.email !== cur.email) await emailFree(b.email, id, db);
    if (b.status === 'INACTIVE' && cur.status === 'ACTIVE') {
      if (id === req.user.id) throw conflict('You cannot deactivate your own account. Ask another super admin.');
      await assertAnotherActive(id, db);
    }
    if (password || b.status === 'INACTIVE') await endAllSessions(id, db);
    return db.user.update({ where: { id }, data: { ...b, ...(password ? { passwordHash: await hashPassword(password) } : {}) }, select: FIELDS });
  });
  const diff = changes(before, { ...b, ...(password ? { password: 'x' } : {}) });
  if (Object.keys(diff).length) {
    const action = diff.status ? (u.status === 'ACTIVE' ? 'USER_ACTIVATED' : 'USER_DEACTIVATED') : diff.password ? 'USER_PASSWORD_SET' : 'USER_UPDATED';
    const what = { USER_ACTIVATED: 'Activated super admin', USER_DEACTIVATED: 'Deactivated super admin', USER_PASSWORD_SET: 'Set a new password for super admin' }[action];
    await audit(req, { action, entityType: 'USER', entityId: id, entityLabel: u.email, details: diff, summary: what ? `${what} ${u.name}` : `Edited super admin ${u.name}: ${Object.keys(diff).join(', ')}` });
  }
  res.json({ user: view(u) });
});

/** Emails an invite (no password yet) or a reset link. */
adminUsersRouter.post('/:userId/email-link', async (req, res) => {
  const id = intParam(req.params.userId, 'user');
  const u = await load(id);
  if (u.status !== 'ACTIVE') throw conflict('This super admin is deactivated. Activate them first.');
  const invite = await emailAccessLink(u, null);
  await audit(req, { action: 'USER_LINK_SENT', entityType: 'USER', entityId: id, entityLabel: u.email, summary: `Emailed ${u.passwordHash ? 'a password reset' : 'an invite'} link to super admin ${u.name}`, details: { status: invite.status } });
  res.json({ invite: inviteView(invite) });
});

adminUsersRouter.delete('/:userId', async (req, res) => {
  const id = intParam(req.params.userId, 'user');
  if (id === req.user.id) throw conflict('You cannot remove your own account. Ask another super admin.');
  const u = await prisma.$transaction(async (db) => {
    const cur = await load(id, db);
    if (cur.status === 'ACTIVE') await assertAnotherActive(id, db);
    // Records they created keep existing; the created-by links are cleared by the foreign keys (SET NULL).
    await db.user.delete({ where: { id } });
    return cur;
  });
  await audit(req, { action: 'SUPER_ADMIN_REMOVED', entityType: 'USER', entityId: id, entityLabel: u.email, summary: `Removed super admin ${u.name} <${u.email}>` });
  res.json({ deleted: { id } });
});
