// /api/admin/tenants: super admin management of tenants and each tenant's users.
// Every tenant always keeps at least one active TENANT_ADMIN.

import { Router } from 'express';
import { prisma } from '../db.js';
import { hashPassword, requireRole, requireUser } from '../auth.js';
import { badRequest, conflict, intParam, notFound } from '../lib/http.js';
import { emailAccessLink } from '../lib/tokens.js';
import { audit, changes } from '../lib/audit.js';
import { USER_FIELDS, addTenantUser, inviteView, removeTenantUser, sendTenantUserLink, updateTenantUser, usersView } from '../lib/tenantUsers.js';
import { ROBOT_INCLUDE, robotView } from '../lib/robots.js';
import { deleteTenantBody, listQuery, tenantCreateBody, tenantUpdateBody, userCreateBody, userUpdateBody } from '../lib/schemas.js';

export const adminTenantsRouter = Router();
adminTenantsRouter.use(requireUser, requireRole('SUPER_ADMIN'));

// ---- views ---------------------------------------------------------------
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
  const t = await loadTenant(intParam(req.params.tenantId, 'tenant'));
  res.status(201).json(await addTenantUser(req, t, userCreateBody.parse(req.body)));
});

adminTenantsRouter.patch('/:tenantId/users/:userId', async (req, res) => {
  res.json(await updateTenantUser(req, intParam(req.params.tenantId, 'tenant'), intParam(req.params.userId, 'user'), userUpdateBody.parse(req.body)));
});

/** Emails the user an invite link (no password yet) or a reset link (has one). */
adminTenantsRouter.post('/:tenantId/users/:userId/email-link', async (req, res) => {
  res.json(await sendTenantUserLink(req, intParam(req.params.tenantId, 'tenant'), intParam(req.params.userId, 'user')));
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
  res.json(await removeTenantUser(req, intParam(req.params.tenantId, 'tenant'), intParam(req.params.userId, 'user')));
});
