// /api/admin/tenants: super admin management of tenants and each tenant's users.
// Every tenant always keeps at least one active TENANT_ADMIN.

import { Router } from 'express';
import { prisma } from '../db.js';
import { endAllSessions, hashPassword, requireRole, requireUser } from '../auth.js';
import { badRequest, conflict, intParam, notFound } from '../lib/http.js';
import { emailAccessLink } from '../lib/tokens.js';
import { audit, changes } from '../lib/audit.js';
import { ROLE_NAME } from '../lib/labels.js';
import { ROBOT_INCLUDE, robotView } from '../lib/robots.js';
import { deleteTenantBody, listQuery, tenantCreateBody, tenantUpdateBody, userCreateBody, userUpdateBody } from '../lib/schemas.js';

export const adminTenantsRouter = Router();
adminTenantsRouter.use(requireUser, requireRole('SUPER_ADMIN'));

// ---- views ---------------------------------------------------------------
const USER_FIELDS = { id: true, tenantId: true, name: true, email: true, phone: true, role: true, status: true, lastLoginAt: true, createdAt: true, updatedAt: true, passwordHash: true };

/** Never returns the hash; hasPassword=false means the user has not accepted their invite yet. */
const userView = ({ passwordHash, ...u }) => ({ ...u, hasPassword: !!passwordHash });
const usersView = (users) => users.map(userView).sort(byRoleThenName);

/** What the super admin sees after an email attempt. The link lets them share it another way if needed. */
const inviteView = (r) => (r ? { kind: r.kind, status: r.status, error: r.error, url: r.url } : null);

function tenantView(t) {
  const users = t.users || [];
  return {
    id: t.id, name: t.name, code: t.code, contactEmail: t.contactEmail, contactPhone: t.contactPhone,
    address: t.address, city: t.city, fleetSize: t.fleetSize, status: t.status,
    createdAt: t.createdAt, updatedAt: t.updatedAt,
    createdBy: t.createdBy ? { id: t.createdBy.id, name: t.createdBy.name } : null,
    userCount: users.length,
    robotCount: t._count?.robots ?? 0,
    siteCount: t._count?.sites ?? 0,
    activeUserCount: users.filter((u) => u.status === 'ACTIVE').length,
    pendingInvites: users.filter((u) => u.passwordHash === null).length,
    admins: users.filter((u) => u.role === 'TENANT_ADMIN').map((u) => ({ id: u.id, name: u.name, email: u.email, status: u.status })),
  };
}

const byRoleThenName = (a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'TENANT_ADMIN' ? -1 : 1);

async function loadTenant(id, db = prisma) {
  const t = await db.tenant.findUnique({
    where: { id },
    include: { users: { select: USER_FIELDS }, createdBy: { select: { id: true, name: true } }, _count: { select: { robots: true, sites: true } } },
  });
  if (!t) throw notFound('Tenant not found.');
  return t;
}

const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28).replace(/-+$/, '') || 'tenant';

async function freeCode(name, db) {
  const base = slugify(name).padEnd(3, '0');
  for (let i = 1; ; i += 1) {
    const code = i === 1 ? base : `${base}-${i}`;
    if (!(await db.tenant.findUnique({ where: { code } }))) return code;
  }
}

async function assertEmailFree(email, db = prisma, exceptUserId = 0) {
  const u = await db.user.findUnique({ where: { email } });
  if (u && u.id !== exceptUserId) throw conflict('A user with this email already exists.', { fields: { email: 'Already in use.' } });
}

// ---- tenants -------------------------------------------------------------
adminTenantsRouter.get('/', async (req, res) => {
  const { q, status, page, pageSize } = listQuery.parse(req.query);
  const where = {
    ...(status ? { status } : {}),
    ...(q ? { OR: [{ name: { contains: q } }, { code: { contains: q } }, { contactEmail: { contains: q } }, { city: { contains: q } }] } : {}),
  };
  const [rows, total, byStatus, userTotal] = await Promise.all([
    prisma.tenant.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize,
      include: { users: { select: { id: true, name: true, email: true, role: true, status: true, passwordHash: true } }, _count: { select: { robots: true, sites: true } } },
    }),
    prisma.tenant.count({ where }),
    prisma.tenant.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.user.count({ where: { tenantId: { not: null } } }),
  ]);
  const n = (s) => byStatus.find((x) => x.status === s)?._count._all || 0;
  res.json({
    tenants: rows.map(tenantView),
    page, pageSize, total,
    summary: { total: n('ACTIVE') + n('SUSPENDED'), active: n('ACTIVE'), suspended: n('SUSPENDED'), users: userTotal },
  });
});

/** Every tenant's id, name, code and status, for dropdowns (not paged). */
adminTenantsRouter.get('/options', async (req, res) => {
  const tenants = await prisma.tenant.findMany({ select: { id: true, name: true, code: true, status: true }, orderBy: { name: 'asc' } });
  res.json({ tenants });
});

adminTenantsRouter.post('/', async (req, res) => {
  const b = tenantCreateBody.parse(req.body);
  const passwordHash = b.admin.password ? await hashPassword(b.admin.password) : null;
  const id = await prisma.$transaction(async (db) => {
    const same = b.code ? await db.tenant.findUnique({ where: { code: b.code }, select: { id: true, name: true } }) : null;
    if (same) throw conflict(`The workspace ID is already used by ${same.name}.`, { fields: { code: 'Already taken.' }, existing: same });
    const owner = await db.user.findUnique({ where: { email: b.admin.email }, select: { tenant: { select: { id: true, name: true } } } });
    if (owner) {
      throw conflict(owner.tenant ? `${b.admin.email} is already a user of ${owner.tenant.name}.` : 'A user with this email already exists.',
        { fields: { 'admin.email': 'Already in use.' }, ...(owner.tenant ? { existing: owner.tenant } : {}) });
    }
    const t = await db.tenant.create({
      data: {
        name: b.name, code: b.code || (await freeCode(b.name, db)),
        contactEmail: b.contactEmail || b.admin.email, contactPhone: b.contactPhone || b.admin.phone,
        address: b.address, city: b.city, fleetSize: b.fleetSize, createdById: req.user.id,
        users: { create: { name: b.admin.name, email: b.admin.email, phone: b.admin.phone, passwordHash, role: 'TENANT_ADMIN' } },
      },
    });
    return t.id;
  });
  const t = await loadTenant(id);
  const admin = t.users.find((u) => u.email === b.admin.email);
  const invite = b.admin.sendInvite ? await emailAccessLink(admin, t) : null;
  await audit(req, {
    action: 'TENANT_CREATED', entityType: 'TENANT', entityId: t.id, entityLabel: t.name, tenantId: t.id,
    summary: `Added tenant ${t.name} (${t.code}) with tenant admin ${admin.name} <${admin.email}>${invite ? ', invite emailed' : ', temporary password set'}`,
    details: { code: t.code, admin: admin.email },
  });
  res.status(201).json({ tenant: tenantView(t), users: usersView(t.users), invite: inviteView(invite) });
});

adminTenantsRouter.get('/:tenantId', async (req, res) => {
  const t = await loadTenant(intParam(req.params.tenantId, 'tenant'));
  res.json({ tenant: tenantView(t), users: usersView(t.users) });
});

adminTenantsRouter.patch('/:tenantId', async (req, res) => {
  const id = intParam(req.params.tenantId, 'tenant');
  const b = tenantUpdateBody.parse(req.body);
  const cur = await loadTenant(id);
  if (b.code && (await prisma.tenant.findFirst({ where: { code: b.code, NOT: { id } } }))) {
    throw conflict('This workspace ID is already taken.', { fields: { code: 'Already taken.' } });
  }
  await prisma.tenant.update({ where: { id }, data: b });
  const t = await loadTenant(id);
  const diff = changes(cur, b);
  if (Object.keys(diff).length) {
    const status = diff.status ? (t.status === 'SUSPENDED' ? 'TENANT_SUSPENDED' : 'TENANT_REACTIVATED') : null;
    await audit(req, {
      action: status || 'TENANT_UPDATED', entityType: 'TENANT', entityId: id, entityLabel: t.name, tenantId: id, details: diff,
      summary: status === 'TENANT_SUSPENDED' ? `Suspended ${t.name}` : status ? `Reactivated ${t.name}` : `Edited ${t.name}: ${Object.keys(diff).join(', ')}`,
    });
  }
  res.json({ tenant: tenantView(t), users: usersView(t.users) });
});

// ---- tenant users --------------------------------------------------------
adminTenantsRouter.get('/:tenantId/users', async (req, res) => {
  const t = await loadTenant(intParam(req.params.tenantId, 'tenant'));
  res.json({ users: usersView(t.users) });
});

adminTenantsRouter.post('/:tenantId/users', async (req, res) => {
  const tenantId = intParam(req.params.tenantId, 'tenant');
  const b = userCreateBody.parse(req.body);
  const t = await loadTenant(tenantId);
  await assertEmailFree(b.email);
  const user = await prisma.user.create({
    data: { tenantId, name: b.name, email: b.email, phone: b.phone, role: b.role, passwordHash: b.password ? await hashPassword(b.password) : null },
    select: USER_FIELDS,
  });
  const invite = b.sendInvite ? await emailAccessLink(user, t) : null;
  await audit(req, {
    action: 'USER_ADDED', entityType: 'USER', entityId: user.id, entityLabel: user.email, tenantId,
    summary: `Added ${user.name} <${user.email}> to ${t.name} as ${ROLE_NAME[user.role]}${invite ? ', invite emailed' : ', temporary password set'}`,
  });
  res.status(201).json({ user: userView(user), invite: inviteView(invite) });
});

adminTenantsRouter.patch('/:tenantId/users/:userId', async (req, res) => {
  const tenantId = intParam(req.params.tenantId, 'tenant');
  const userId = intParam(req.params.userId, 'user');
  const { password, ...b } = userUpdateBody.parse(req.body);

  let before;
  const user = await prisma.$transaction(async (db) => {
    const cur = await db.user.findFirst({ where: { id: userId, tenantId } });
    before = cur;
    if (!cur) throw notFound('User not found in this tenant.');
    if (b.email && b.email !== cur.email) await assertEmailFree(b.email, db, userId);

    const wasActiveAdmin = cur.role === 'TENANT_ADMIN' && cur.status === 'ACTIVE';
    const staysActiveAdmin = (b.role ?? cur.role) === 'TENANT_ADMIN' && (b.status ?? cur.status) === 'ACTIVE';
    if (wasActiveAdmin && !staysActiveAdmin) {
      const others = await db.user.count({ where: { tenantId, role: 'TENANT_ADMIN', status: 'ACTIVE', NOT: { id: userId } } });
      if (!others) throw conflict('Every tenant needs at least one active tenant admin. Make another user admin first.');
    }
    // A new password or deactivation signs the user out of every device.
    if (password || b.status === 'INACTIVE') await endAllSessions(userId, db);
    return db.user.update({
      where: { id: userId },
      data: { ...b, ...(password ? { passwordHash: await hashPassword(password) } : {}) },
      select: USER_FIELDS,
    });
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
  res.json({ user: userView(user) });
});

/** Emails the user an invite link (no password yet) or a reset link (has one). */
adminTenantsRouter.post('/:tenantId/users/:userId/email-link', async (req, res) => {
  const tenantId = intParam(req.params.tenantId, 'tenant');
  const userId = intParam(req.params.userId, 'user');
  const user = await prisma.user.findFirst({ where: { id: userId, tenantId }, include: { tenant: true } });
  if (!user) throw notFound('User not found in this tenant.');
  if (user.status !== 'ACTIVE') throw conflict('This user is deactivated. Activate them first.');
  const invite = await emailAccessLink(user, user.tenant);
  await audit(req, {
    action: 'USER_LINK_SENT', entityType: 'USER', entityId: userId, entityLabel: user.email, tenantId,
    summary: `Emailed ${user.passwordHash ? 'a password reset' : 'an invite'} link to ${user.name} <${user.email}>`, details: { status: invite?.status },
  });
  res.json({ invite: inviteView(invite) });
});

/** Recent emails sent to this tenant's users (newest first). */
adminTenantsRouter.get('/:tenantId/emails', async (req, res) => {
  const tenantId = intParam(req.params.tenantId, 'tenant');
  const emails = await prisma.emailLog.findMany({
    where: { tenantId }, orderBy: { id: 'desc' }, take: 50,
    select: { id: true, toEmail: true, template: true, subject: true, status: true, error: true, createdAt: true, userId: true },
  });
  res.json({ emails });
});

/** The tenant's robots and sites, for the super admin's tenant page. */
adminTenantsRouter.get('/:tenantId/robots', async (req, res) => {
  const tenantId = intParam(req.params.tenantId, 'tenant');
  await loadTenant(tenantId);
  const [robots, sites] = await Promise.all([
    prisma.robot.findMany({ where: { tenantId }, include: ROBOT_INCLUDE, orderBy: { serialNo: 'asc' } }),
    prisma.site.findMany({ where: { tenantId }, include: { _count: { select: { robots: true } } }, orderBy: { name: 'asc' } }),
  ]);
  res.json({ robots: robots.map(robotView), sites: sites.map((s) => ({ id: s.id, name: s.name, city: s.city, status: s.status, robotCount: s._count.robots })) });
});

/**
 * Deletes a tenant with its users and sites. Refused while it still has robots (take them back first),
 * and the caller must repeat the workspace ID to confirm. Email and robot history rows are kept.
 */
adminTenantsRouter.delete('/:tenantId', async (req, res) => {
  const id = intParam(req.params.tenantId, 'tenant');
  const { confirmCode } = deleteTenantBody.parse(req.body || {});
  const t = await loadTenant(id);
  if (confirmCode !== t.code) throw badRequest(`Type the workspace ID "${t.code}" to confirm.`, { fields: { confirmCode: 'Does not match.' } });
  const robots = await prisma.robot.count({ where: { tenantId: id } });
  if (robots) throw conflict(`${t.name} still has ${robots} robot${robots > 1 ? 's' : ''}. Take ${robots > 1 ? 'them' : 'it'} back to stock first.`);
  const contracts = await prisma.contract.count({ where: { tenantId: id } });
  if (contracts) throw conflict(`${t.name} has ${contracts} AMC/CMC contract${contracts > 1 ? 's' : ''} on record. Delete ${contracts > 1 ? 'them' : 'it'} first.`);
  await prisma.$transaction([
    prisma.site.deleteMany({ where: { tenantId: id } }),
    prisma.user.deleteMany({ where: { tenantId: id } }),
    prisma.tenant.delete({ where: { id } }),
  ]);
  await audit(req, { action: 'TENANT_DELETED', entityType: 'TENANT', entityId: id, entityLabel: t.name, summary: `Deleted tenant ${t.name} (${t.code}) with its ${t.users.length} user${t.users.length === 1 ? '' : 's'}` });
  res.json({ deleted: { id, name: t.name } });
});

/** Removes a user from the tenant for good (sign-in links and sessions go with them). Keeps the last active admin. */
adminTenantsRouter.delete('/:tenantId/users/:userId', async (req, res) => {
  const tenantId = intParam(req.params.tenantId, 'tenant');
  const userId = intParam(req.params.userId, 'user');
  const u = await prisma.$transaction(async (db) => {
    const u = await db.user.findFirst({ where: { id: userId, tenantId } });
    if (!u) throw notFound('User not found in this tenant.');
    if (u.role === 'TENANT_ADMIN' && u.status === 'ACTIVE') {
      const others = await db.user.count({ where: { tenantId, role: 'TENANT_ADMIN', status: 'ACTIVE', NOT: { id: userId } } });
      if (!others) throw conflict('This is the only active tenant admin. Make another user admin before removing them.');
    }
    await db.user.delete({ where: { id: userId } });
    return u;
  });
  await audit(req, { action: 'USER_DELETED', entityType: 'USER', entityId: userId, entityLabel: u.email, tenantId, summary: `Removed ${u.name} <${u.email}> (${ROLE_NAME[u.role]})` });
  res.json({ deleted: { id: userId } });
});
