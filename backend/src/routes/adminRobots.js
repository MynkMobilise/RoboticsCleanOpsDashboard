// /api/admin/robots: robot master for super admins. Add robots, edit them, and give them to tenants.
// Giving a robot to another tenant (or taking it back) clears its site, since sites belong to tenants.

import { Router } from 'express';
import { prisma } from '../db.js';
import { requireRole, requireUser } from '../auth.js';
import { badRequest, conflict, intParam, notFound } from '../lib/http.js';
import { ROBOT_INCLUDE, dates, robotView } from '../lib/robots.js';
import { robotAssignBody, robotBulkBody, robotCreateBody, robotListQuery, robotUpdateBody } from '../lib/schemas.js';

export const adminRobotsRouter = Router();
adminRobotsRouter.use(requireUser, requireRole('SUPER_ADMIN'));

async function assertTenant(tenantId, db = prisma) {
  if (tenantId == null) return null;
  const t = await db.tenant.findUnique({ where: { id: tenantId } });
  if (!t) throw badRequest('That tenant does not exist.', { fields: { tenantId: 'Unknown tenant.' } });
  return t;
}

adminRobotsRouter.get('/', async (req, res) => {
  const { q, status, tenant, page, pageSize } = robotListQuery.parse(req.query);
  const where = {
    ...(status ? { status } : {}),
    ...(tenant === 'none' ? { tenantId: null } : tenant ? { tenantId: tenant } : {}),
    ...(q ? { OR: [{ serialNo: { contains: q } }, { name: { contains: q } }, { keenonDeviceId: { contains: q } }, { model: { contains: q } }] } : {}),
  };
  const [rows, matching, total, assigned, retired, maintenance] = await Promise.all([
    prisma.robot.findMany({ where, include: ROBOT_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
    prisma.robot.count({ where }),
    prisma.robot.count(),
    prisma.robot.count({ where: { tenantId: { not: null } } }),
    prisma.robot.count({ where: { status: 'RETIRED' } }),
    prisma.robot.count({ where: { status: 'MAINTENANCE' } }),
  ]);
  const unassigned = await prisma.robot.count({ where: { tenantId: null, status: { not: 'RETIRED' } } });
  res.json({ robots: rows.map(robotView), page, pageSize, total: matching, summary: { total, assigned, unassigned, maintenance, retired } });
});

adminRobotsRouter.post('/', async (req, res) => {
  const b = robotCreateBody.parse(req.body);
  await assertTenant(b.tenantId);
  const r = await prisma.$transaction(async (db) => {
    const robot = await db.robot.create({
      data: { ...dates(b), tenantId: b.tenantId ?? null, assignedAt: b.tenantId ? new Date() : null, createdById: req.user.id },
    });
    if (b.tenantId) await db.robotAssignment.create({ data: { robotId: robot.id, action: 'ASSIGNED_TENANT', tenantId: b.tenantId, byUserId: req.user.id } });
    return db.robot.findUnique({ where: { id: robot.id }, include: ROBOT_INCLUDE });
  });
  res.status(201).json({ robot: robotView(r) });
});

adminRobotsRouter.post('/bulk', async (req, res) => {
  const b = robotBulkBody.parse(req.body);
  const serials = [...new Set(b.serialNos)];
  if (serials.length !== b.serialNos.length) throw badRequest('The list has the same serial number more than once.');
  await assertTenant(b.tenantId);
  const taken = await prisma.robot.findMany({ where: { serialNo: { in: serials } }, select: { serialNo: true } });
  if (taken.length) throw conflict(`Already in the robot master: ${taken.map((t) => t.serialNo).join(', ')}`);
  const created = await prisma.$transaction(async (db) => {
    const now = new Date();
    const out = [];
    for (const serialNo of serials) {
      const r = await db.robot.create({
        data: { ...dates({ purchaseDate: b.purchaseDate, warrantyUntil: b.warrantyUntil }), serialNo, manufacturer: b.manufacturer, model: b.model,
          tenantId: b.tenantId ?? null, assignedAt: b.tenantId ? now : null, createdById: req.user.id },
      });
      if (b.tenantId) await db.robotAssignment.create({ data: { robotId: r.id, action: 'ASSIGNED_TENANT', tenantId: b.tenantId, byUserId: req.user.id } });
      out.push(r.id);
    }
    return db.robot.findMany({ where: { id: { in: out } }, include: ROBOT_INCLUDE, orderBy: { id: 'asc' } });
  });
  res.status(201).json({ robots: created.map(robotView) });
});

adminRobotsRouter.get('/:robotId', async (req, res) => {
  const id = intParam(req.params.robotId, 'robot');
  const r = await prisma.robot.findUnique({ where: { id }, include: ROBOT_INCLUDE });
  if (!r) throw notFound('Robot not found.');
  const history = await prisma.robotAssignment.findMany({
    where: { robotId: id }, orderBy: { id: 'desc' }, take: 50,
    include: { tenant: { select: { id: true, name: true } }, site: { select: { id: true, name: true } }, byUser: { select: { id: true, name: true } } },
  });
  res.json({ robot: robotView(r), history });
});

adminRobotsRouter.patch('/:robotId', async (req, res) => {
  const id = intParam(req.params.robotId, 'robot');
  const b = robotUpdateBody.parse(req.body);
  const cur = await prisma.robot.findUnique({ where: { id } });
  if (!cur) throw notFound('Robot not found.');
  const r = await prisma.robot.update({ where: { id }, data: dates(b), include: ROBOT_INCLUDE });
  res.json({ robot: robotView(r) });
});

/** Gives robots to a tenant (tenantId) or takes them back (tenantId: null). */
adminRobotsRouter.post('/assign', async (req, res) => {
  const { robotIds, tenantId } = robotAssignBody.parse(req.body);
  const ids = [...new Set(robotIds)];
  await assertTenant(tenantId);
  const robots = await prisma.robot.findMany({ where: { id: { in: ids } } });
  if (robots.length !== ids.length) throw notFound('One or more robots were not found.');
  if (tenantId && robots.some((r) => r.status === 'RETIRED')) throw conflict('Retired robots cannot be given to a tenant.');
  const changing = robots.filter((r) => r.tenantId !== tenantId);
  await prisma.$transaction(async (db) => {
    const now = new Date();
    for (const r of changing) {
      if (r.tenantId) await db.robotAssignment.create({ data: { robotId: r.id, action: 'UNASSIGNED_TENANT', tenantId: r.tenantId, siteId: r.siteId, byUserId: req.user.id } });
      if (tenantId) await db.robotAssignment.create({ data: { robotId: r.id, action: 'ASSIGNED_TENANT', tenantId, byUserId: req.user.id } });
    }
    await db.robot.updateMany({ where: { id: { in: changing.map((r) => r.id) } }, data: { tenantId, siteId: null, assignedAt: tenantId ? now : null } });
  });
  const out = await prisma.robot.findMany({ where: { id: { in: ids } }, include: ROBOT_INCLUDE, orderBy: { id: 'asc' } });
  res.json({ robots: out.map(robotView), changed: changing.length });
});

/** Deletes a robot entered by mistake. Only robots in stock; a robot with a tenant must be taken back first. */
adminRobotsRouter.delete('/:robotId', async (req, res) => {
  const id = intParam(req.params.robotId, 'robot');
  const r = await prisma.robot.findUnique({ where: { id } });
  if (!r) throw notFound('Robot not found.');
  if (r.tenantId) throw conflict('This robot belongs to a tenant. Take it back to stock before deleting it.');
  await prisma.robot.delete({ where: { id } });
  res.json({ deleted: { id, serialNo: r.serialNo } });
});
