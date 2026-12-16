// /api/admin/contracts: AMC/CMC maintenance contracts per tenant, covering some of its robots.
// Status (active, expiring within 60 days, expired, upcoming) comes from the dates, so nothing goes stale.

import { Router } from 'express';
import { prisma } from '../db.js';
import { requireRole, requireUser } from '../auth.js';
import { badRequest, conflict, intParam, notFound } from '../lib/http.js';
import { CONTRACT_INCLUDE, asDate, contractView, stateWhere } from '../lib/contracts.js';
import { audit, changes } from '../lib/audit.js';
import { CONTRACT_STATES, contractCreateBody, contractListQuery, contractUpdateBody } from '../lib/schemas.js';

export const adminContractsRouter = Router();
adminContractsRouter.use(requireUser, requireRole('SUPER_ADMIN'));

/**
 * Robots on a contract must belong to its tenant, and a robot can be on only one contract at a time
 * (no two contracts with overlapping dates). Returns the de-duplicated robot ids.
 */
async function checkRobots(db, { tenantId, robotIds, startDate, endDate, exceptId }) {
  const ids = [...new Set(robotIds)];
  if (!ids.length) return ids;
  const robots = await db.robot.findMany({ where: { id: { in: ids } }, select: { id: true, serialNo: true, tenantId: true } });
  if (robots.length !== ids.length) throw badRequest('One or more robots were not found.', { fields: { robotIds: 'Unknown robot.' } });
  const other = robots.filter((r) => r.tenantId !== tenantId);
  if (other.length) throw badRequest(`Not with this tenant: ${other.map((r) => r.serialNo).join(', ')}`, { fields: { robotIds: 'Pick robots that belong to this tenant.' } });
  const clash = await db.contractRobot.findMany({
    where: { robotId: { in: ids }, contract: { id: exceptId ? { not: exceptId } : undefined, startDate: { lte: endDate }, endDate: { gte: startDate } } },
    include: { robot: { select: { serialNo: true } }, contract: { select: { contractNo: true } } },
  });
  if (clash.length) {
    const list = clash.map((c) => `${c.robot.serialNo} (${c.contract.contractNo})`).join(', ');
    throw conflict(`Already under another contract for these dates: ${list}`, { fields: { robotIds: 'Some robots already have a contract for these dates.' } });
  }
  return ids;
}

const data = (b) => {
  const { robotIds, tenantId, ...rest } = b; // eslint-disable-line no-unused-vars
  const out = { ...rest };
  if (out.startDate) out.startDate = asDate(out.startDate);
  if (out.endDate) out.endDate = asDate(out.endDate);
  return out;
};

adminContractsRouter.get('/', async (req, res) => {
  const { q, tenant, type, state, page, pageSize } = contractListQuery.parse(req.query);
  const base = {
    ...(tenant ? { tenantId: tenant } : {}),
    ...(type ? { type } : {}),
    ...(q ? { OR: [{ contractNo: { contains: q } }, { provider: { contains: q } }, { tenant: { name: { contains: q } } }] } : {}),
  };
  const where = { ...base, ...stateWhere(state) };
  const now = new Date();
  const [rows, matching, ...counts] = await Promise.all([
    prisma.contract.findMany({
      where, include: { tenant: CONTRACT_INCLUDE.tenant, _count: { select: { robots: true } } },
      orderBy: [{ endDate: 'asc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize,
    }),
    prisma.contract.count({ where }),
    ...CONTRACT_STATES.map((s) => prisma.contract.count({ where: { ...base, ...stateWhere(s, now) } })),
  ]);
  const summary = Object.fromEntries(CONTRACT_STATES.map((s, i) => [s.toLowerCase(), counts[i]]));
  summary.total = counts.reduce((a, b) => a + b, 0);
  res.json({ contracts: rows.map((c) => contractView(c, now)), page, pageSize, total: matching, summary });
});

adminContractsRouter.post('/', async (req, res) => {
  const b = contractCreateBody.parse(req.body);
  const tenant = await prisma.tenant.findUnique({ where: { id: b.tenantId } });
  if (!tenant) throw badRequest('That tenant does not exist.', { fields: { tenantId: 'Unknown tenant.' } });
  const c = await prisma.$transaction(async (db) => {
    const robotIds = await checkRobots(db, { tenantId: b.tenantId, robotIds: b.robotIds || [], startDate: asDate(b.startDate), endDate: asDate(b.endDate) });
    const made = await db.contract.create({
      data: { ...data(b), tenantId: b.tenantId, createdById: req.user.id, robots: { create: robotIds.map((robotId) => ({ robotId })) } },
    });
    return db.contract.findUnique({ where: { id: made.id }, include: CONTRACT_INCLUDE });
  });
  await audit(req, {
    action: 'CONTRACT_ADDED', entityType: 'CONTRACT', entityId: c.id, entityLabel: c.contractNo, tenantId: c.tenantId,
    summary: `Added ${c.type} ${c.contractNo} for ${c.tenant.name}, ${b.startDate} to ${b.endDate}, covering ${c.robots.length} robot${c.robots.length === 1 ? '' : 's'}`,
  });
  res.status(201).json({ contract: contractView(c) });
});

adminContractsRouter.get('/:contractId', async (req, res) => {
  const id = intParam(req.params.contractId, 'contract');
  const c = await prisma.contract.findUnique({ where: { id }, include: CONTRACT_INCLUDE });
  if (!c) throw notFound('Contract not found.');
  res.json({ contract: contractView(c) });
});

/** Edits a contract. robotIds, when given, replaces the covered robots. Changing the end date re-arms expiry reminders. */
adminContractsRouter.patch('/:contractId', async (req, res) => {
  const id = intParam(req.params.contractId, 'contract');
  const b = contractUpdateBody.parse(req.body);
  let before;
  const c = await prisma.$transaction(async (db) => {
    const cur = await db.contract.findUnique({ where: { id }, include: { robots: true } });
    if (!cur) throw notFound('Contract not found.');
    before = cur;
    const next = { ...cur, ...data(b) };
    if (next.endDate <= next.startDate) throw badRequest('The end date must be after the start date.', { fields: { endDate: 'Must be after the start date.' } });
    if (next.pmVisitsDone > next.pmVisits) throw badRequest('Visits done cannot be more than the visits in the contract.', { fields: { pmVisitsDone: 'Too many.' } });
    const datesMoved = +next.startDate !== +cur.startDate || +next.endDate !== +cur.endDate;
    if (b.robotIds || datesMoved) {
      const robotIds = await checkRobots(db, { tenantId: cur.tenantId, robotIds: b.robotIds || cur.robots.map((r) => r.robotId), startDate: next.startDate, endDate: next.endDate, exceptId: id });
      if (b.robotIds) {
        await db.contractRobot.deleteMany({ where: { contractId: id } });
        if (robotIds.length) await db.contractRobot.createMany({ data: robotIds.map((robotId) => ({ contractId: id, robotId })) });
      }
    }
    await db.contract.update({ where: { id }, data: { ...data(b), ...(+next.endDate !== +cur.endDate ? { alertedAt: null } : {}) } });
    return db.contract.findUnique({ where: { id }, include: CONTRACT_INCLUDE });
  });
  const { robotIds, ...fields } = data(b); // eslint-disable-line no-unused-vars
  const diff = changes({ ...before, value: before.value == null ? null : Number(before.value) }, fields);
  const oldIds = before.robots.map((r) => r.robotId).sort().join(','), newIds = c.robots.map((r) => r.robotId).sort().join(',');
  if (oldIds !== newIds) diff.robots = [before.robots.length, c.robots.length];
  if (Object.keys(diff).length) {
    await audit(req, {
      action: 'CONTRACT_UPDATED', entityType: 'CONTRACT', entityId: id, entityLabel: c.contractNo, tenantId: c.tenantId, details: diff,
      summary: `Edited ${c.contractNo} (${c.tenant.name}): ${Object.keys(diff).join(', ')}`,
    });
  }
  res.json({ contract: contractView(c) });
});

adminContractsRouter.delete('/:contractId', async (req, res) => {
  const id = intParam(req.params.contractId, 'contract');
  const c = await prisma.contract.findUnique({ where: { id }, include: { tenant: { select: { name: true } } } });
  if (!c) throw notFound('Contract not found.');
  await prisma.contract.delete({ where: { id } });
  await audit(req, { action: 'CONTRACT_DELETED', entityType: 'CONTRACT', entityId: id, entityLabel: c.contractNo, tenantId: c.tenantId, summary: `Deleted ${c.type} ${c.contractNo} for ${c.tenant.name}` });
  res.json({ deleted: { id, contractNo: c.contractNo } });
});
