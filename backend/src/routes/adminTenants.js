// /api/admin/tenants: super admin management of tenants and each tenant's users.
// Every tenant always keeps at least one active TENANT_ADMIN.

import { Router } from 'express';
import { prisma } from '../db.js';
import { hashPassword, requireRole, requireUser } from '../auth.js';
import { conflict, intParam, notFound } from '../lib/http.js';
import { listQuery, tenantCreateBody, tenantUpdateBody, userCreateBody, userUpdateBody } from '../lib/schemas.js';

export const adminTenantsRouter = Router();
adminTenantsRouter.use(requireUser, requireRole('SUPER_ADMIN'));

// ---- views ---------------------------------------------------------------
const USER_FIELDS = { id: true, tenantId: true, name: true, email: true, phone: true, role: true, status: true, lastLoginAt: true, createdAt: true, updatedAt: true };

function tenantView(t) {
  const users = t.users || [];
  return {
    id: t.id, name: t.name, code: t.code, contactEmail: t.contactEmail, contactPhone: t.contactPhone,
    address: t.address, city: t.city, fleetSize: t.fleetSize, status: t.status,
    createdAt: t.createdAt, updatedAt: t.updatedAt,
    createdBy: t.createdBy ? { id: t.createdBy.id, name: t.createdBy.name } : null,
    userCount: users.length,
    activeUserCount: users.filter((u) => u.status === 'ACTIVE').length,
    admins: users.filter((u) => u.role === 'TENANT_ADMIN').map((u) => ({ id: u.id, name: u.name, email: u.email, status: u.status })),
  };
}

const byRoleThenName = (a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'TENANT_ADMIN' ? -1 : 1);

async function loadTenant(id, db = prisma) {
  const t = await db.tenant.findUnique({
    where: { id },
    include: { users: { select: USER_FIELDS }, createdBy: { select: { id: true, name: true } } },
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
  const { q, status } = listQuery.parse(req.query);
  const where = {
    ...(status ? { status } : {}),
    ...(q ? { OR: [{ name: { contains: q } }, { code: { contains: q } }, { contactEmail: { contains: q } }, { city: { contains: q } }] } : {}),
  };
  const [rows, byStatus, userTotal] = await Promise.all([
    prisma.tenant.findMany({
      where, orderBy: { createdAt: 'desc' },
      include: { users: { select: { id: true, name: true, email: true, role: true, status: true } } },
    }),
    prisma.tenant.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.user.count({ where: { tenantId: { not: null } } }),
  ]);
  const n = (s) => byStatus.find((x) => x.status === s)?._count._all || 0;
  res.json({
    tenants: rows.map(tenantView),
    summary: { total: n('ACTIVE') + n('SUSPENDED'), active: n('ACTIVE'), suspended: n('SUSPENDED'), users: userTotal },
  });
});

adminTenantsRouter.post('/', async (req, res) => {
  const b = tenantCreateBody.parse(req.body);
  const passwordHash = await hashPassword(b.admin.password);
  const id = await prisma.$transaction(async (db) => {
    if (b.code && (await db.tenant.findUnique({ where: { code: b.code } }))) {
      throw conflict('This workspace ID is already taken.', { fields: { code: 'Already taken.' } });
    }
    await assertEmailFree(b.admin.email, db);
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
  res.status(201).json({ tenant: tenantView(t), users: t.users.sort(byRoleThenName) });
});

adminTenantsRouter.get('/:tenantId', async (req, res) => {
  const t = await loadTenant(intParam(req.params.tenantId, 'tenant'));
  res.json({ tenant: tenantView(t), users: t.users.sort(byRoleThenName) });
});

adminTenantsRouter.patch('/:tenantId', async (req, res) => {
  const id = intParam(req.params.tenantId, 'tenant');
  const b = tenantUpdateBody.parse(req.body);
  await loadTenant(id);
  if (b.code && (await prisma.tenant.findFirst({ where: { code: b.code, NOT: { id } } }))) {
    throw conflict('This workspace ID is already taken.', { fields: { code: 'Already taken.' } });
  }
  await prisma.tenant.update({ where: { id }, data: b });
  const t = await loadTenant(id);
  res.json({ tenant: tenantView(t), users: t.users.sort(byRoleThenName) });
});

// ---- tenant users --------------------------------------------------------
adminTenantsRouter.get('/:tenantId/users', async (req, res) => {
  const t = await loadTenant(intParam(req.params.tenantId, 'tenant'));
  res.json({ users: t.users.sort(byRoleThenName) });
});

adminTenantsRouter.post('/:tenantId/users', async (req, res) => {
  const tenantId = intParam(req.params.tenantId, 'tenant');
  const b = userCreateBody.parse(req.body);
  await loadTenant(tenantId);
  await assertEmailFree(b.email);
  const user = await prisma.user.create({
    data: { tenantId, name: b.name, email: b.email, phone: b.phone, role: b.role, passwordHash: await hashPassword(b.password) },
    select: USER_FIELDS,
  });
  res.status(201).json({ user });
});

adminTenantsRouter.patch('/:tenantId/users/:userId', async (req, res) => {
  const tenantId = intParam(req.params.tenantId, 'tenant');
  const userId = intParam(req.params.userId, 'user');
  const { password, ...b } = userUpdateBody.parse(req.body);

  const user = await prisma.$transaction(async (db) => {
    const cur = await db.user.findFirst({ where: { id: userId, tenantId } });
    if (!cur) throw notFound('User not found in this tenant.');
    if (b.email && b.email !== cur.email) await assertEmailFree(b.email, db, userId);

    const wasActiveAdmin = cur.role === 'TENANT_ADMIN' && cur.status === 'ACTIVE';
    const staysActiveAdmin = (b.role ?? cur.role) === 'TENANT_ADMIN' && (b.status ?? cur.status) === 'ACTIVE';
    if (wasActiveAdmin && !staysActiveAdmin) {
      const others = await db.user.count({ where: { tenantId, role: 'TENANT_ADMIN', status: 'ACTIVE', NOT: { id: userId } } });
      if (!others) throw conflict('Every tenant needs at least one active tenant admin. Make another user admin first.');
    }
    return db.user.update({
      where: { id: userId },
      data: { ...b, ...(password ? { passwordHash: await hashPassword(password) } : {}) },
      select: USER_FIELDS,
    });
  });
  res.json({ user });
});
