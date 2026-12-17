// Managing a tenant's users, shared by the super admin console (/api/admin/tenants/:id/users)
// and the tenant admin's Team page (/api/tenant/team). Every tenant keeps at least one active TENANT_ADMIN.
// `self` (the acting user's id) adds the tenant-admin guards: you cannot demote, deactivate or remove yourself.

import { prisma } from '../db.js';
import { endAllSessions, hashPassword } from '../auth.js';
import { conflict, notFound } from './http.js';
import { emailAccessLink } from './tokens.js';
import { audit, changes } from './audit.js';
import { ROLE_NAME } from './labels.js';

export const USER_FIELDS = { id: true, tenantId: true, name: true, email: true, phone: true, role: true, status: true, lastLoginAt: true, createdAt: true, updatedAt: true, passwordHash: true };

/** Never returns the hash; hasPassword=false means the user has not accepted their invite yet. */
export const userView = ({ passwordHash, ...u }) => ({ ...u, hasPassword: !!passwordHash });
export const byRoleThenName = (a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'TENANT_ADMIN' ? -1 : 1);
export const usersView = (users) => users.map(userView).sort(byRoleThenName);
/** What the admin sees after an email attempt. The link lets them share it another way if needed. */
export const inviteView = (r) => (r ? { kind: r.kind, status: r.status, error: r.error, url: r.url } : null);

export async function assertEmailFree(email, db = prisma, exceptUserId = 0) {
  const u = await db.user.findUnique({ where: { email } });
  if (u && u.id !== exceptUserId) throw conflict('A user with this email already exists.', { fields: { email: 'Already in use.' } });
}

const LAST_ADMIN = 'Every organisation needs at least one active tenant admin. Make another user admin first.';
const otherActiveAdmins = (db, tenantId, userId) => db.user.count({ where: { tenantId, role: 'TENANT_ADMIN', status: 'ACTIVE', NOT: { id: userId } } });

export async function addTenantUser(req, tenant, b) {
  await assertEmailFree(b.email);
  const user = await prisma.user.create({
    data: { tenantId: tenant.id, name: b.name, email: b.email, phone: b.phone, role: b.role, passwordHash: b.password ? await hashPassword(b.password) : null },
    select: USER_FIELDS,
  });
  const invite = b.sendInvite ? await emailAccessLink(user, tenant) : null;
  await audit(req, {
    action: 'USER_ADDED', entityType: 'USER', entityId: user.id, entityLabel: user.email, tenantId: tenant.id,
    summary: `Added ${user.name} <${user.email}> to ${tenant.name} as ${ROLE_NAME[user.role]}${invite ? ', invite emailed' : ', temporary password set'}`,
  });
  return { user: userView(user), invite: inviteView(invite) };
}

export async function updateTenantUser(req, tenantId, userId, { password, ...b }, { self } = {}) {
  let before;
  const user = await prisma.$transaction(async (db) => {
    const cur = await db.user.findFirst({ where: { id: userId, tenantId } });
    before = cur;
    if (!cur) throw notFound('User not found in this organisation.');
    if (b.email && b.email !== cur.email) await assertEmailFree(b.email, db, userId);
    if (self === userId) {
      if (b.status === 'INACTIVE') throw conflict('You cannot deactivate your own account. Ask another tenant admin.');
      if (b.role && b.role !== cur.role) throw conflict('You cannot change your own role. Ask another tenant admin.');
      if (password) throw conflict('Change your own password from My profile.');
    }
    const wasActiveAdmin = cur.role === 'TENANT_ADMIN' && cur.status === 'ACTIVE';
    const staysActiveAdmin = (b.role ?? cur.role) === 'TENANT_ADMIN' && (b.status ?? cur.status) === 'ACTIVE';
    if (wasActiveAdmin && !staysActiveAdmin && !(await otherActiveAdmins(db, tenantId, userId))) throw conflict(LAST_ADMIN);
    // A new password or deactivation signs the user out of every device.
    if (password || b.status === 'INACTIVE') await endAllSessions(userId, db);
    return db.user.update({ where: { id: userId }, data: { ...b, ...(password ? { passwordHash: await hashPassword(password) } : {}) }, select: USER_FIELDS });
  });
  const diff = changes(before, { ...b, ...(password ? { password: 'x' } : {}) });
  if (Object.keys(diff).length) {
    const action = diff.status ? (user.status === 'ACTIVE' ? 'USER_ACTIVATED' : 'USER_DEACTIVATED')
      : diff.role ? 'USER_ROLE_CHANGED' : diff.password ? 'USER_PASSWORD_SET' : 'USER_UPDATED';
    const what = { USER_ACTIVATED: 'Activated', USER_DEACTIVATED: 'Deactivated', USER_PASSWORD_SET: 'Set a new password for' }[action];
    await audit(req, {
      action, entityType: 'USER', entityId: userId, entityLabel: user.email, tenantId, details: diff,
      summary: action === 'USER_ROLE_CHANGED' ? `Made ${user.name} ${ROLE_NAME[user.role]}` : what ? `${what} ${user.name}` : `Edited ${user.name}: ${Object.keys(diff).join(', ')}`,
    });
  }
  return { user: userView(user) };
}

/** Emails the user an invite link (no password yet) or a reset link (has one). */
export async function sendTenantUserLink(req, tenantId, userId) {
  const user = await prisma.user.findFirst({ where: { id: userId, tenantId }, include: { tenant: true } });
  if (!user) throw notFound('User not found in this organisation.');
  if (user.status !== 'ACTIVE') throw conflict('This user is deactivated. Activate them first.');
  const invite = await emailAccessLink(user, user.tenant);
  await audit(req, {
    action: 'USER_LINK_SENT', entityType: 'USER', entityId: userId, entityLabel: user.email, tenantId,
    summary: `Emailed ${user.passwordHash ? 'a password reset' : 'an invite'} link to ${user.name} <${user.email}>`, details: { status: invite?.status },
  });
  return { invite: inviteView(invite) };
}

/** Removes a user for good (sign-in links and sessions go with them). Keeps the last active admin. */
export async function removeTenantUser(req, tenantId, userId, { self } = {}) {
  if (self === userId) throw conflict('You cannot remove your own account. Ask another tenant admin.');
  const u = await prisma.$transaction(async (db) => {
    const u = await db.user.findFirst({ where: { id: userId, tenantId } });
    if (!u) throw notFound('User not found in this organisation.');
    if (u.role === 'TENANT_ADMIN' && u.status === 'ACTIVE' && !(await otherActiveAdmins(db, tenantId, userId))) {
      throw conflict('This is the only active tenant admin. Make another user admin before removing them.');
    }
    await db.user.delete({ where: { id: userId } });
    return u;
  });
  await audit(req, { action: 'USER_DELETED', entityType: 'USER', entityId: userId, entityLabel: u.email, tenantId, summary: `Removed ${u.name} <${u.email}> (${ROLE_NAME[u.role]})` });
  return { deleted: { id: userId } };
}
