// /api/tenant: the signed-in tenant's own sites and robots.
// Everyone in the tenant can read; only TENANT_ADMIN can add/edit sites and map robots to sites.

import { Router } from 'express';
import { prisma } from '../db.js';
import { requireRole, requireUser } from '../auth.js';
import { badRequest, conflict, intParam, notFound } from '../lib/http.js';
import { ROBOT_INCLUDE, robotView } from '../lib/robots.js';
import { robotMapBody, robotNameBody, siteBody, siteUpdateBody, upkeepBody } from '../lib/schemas.js';
import { ACTION_PAST, LOG_INCLUDE, UPKEEP, logView, recordUpkeep } from '../lib/maintenance.js';
import { CONTRACT_INCLUDE, contractView, today } from '../lib/contracts.js';
import { audit, changes } from '../lib/audit.js';
import { fleetLive, fleetSnapshot } from '../lib/fleetSnapshot.js';
const serialList = (rs) => rs.length > 6 ? `${rs.slice(0, 5).map((r) => r.serialNo).join(', ')} and ${rs.length - 5} more` : rs.map((r) => r.serialNo).join(', ');


export const tenantRouter = Router();
tenantRouter.use(requireUser, requireRole('TENANT_ADMIN', 'TENANT_USER'));
const adminOnly = requireRole('TENANT_ADMIN');

const siteView = (s) => ({
  id: s.id, tenantId: s.tenantId, name: s.name, code: s.code, address: s.address, city: s.city, floors: s.floors,
  contactName: s.contactName, contactPhone: s.contactPhone, status: s.status, createdAt: s.createdAt, updatedAt: s.updatedAt,
  robotCount: s._count?.robots ?? 0,
});

const SITE_DUP = 'You already have a site with this name.';

tenantRouter.get('/sites', async (req, res) => {
  const sites = await prisma.site.findMany({ where: { tenantId: req.user.tenantId }, include: { _count: { select: { robots: true } } }, orderBy: { name: 'asc' } });
  res.json({ sites: sites.map(siteView) });
});

tenantRouter.post('/sites', adminOnly, async (req, res) => {
  const b = siteBody.parse(req.body);
  if (await prisma.site.findFirst({ where: { tenantId: req.user.tenantId, name: b.name } })) throw conflict(SITE_DUP, { fields: { name: 'Already used.' } });
  const s = await prisma.site.create({ data: { ...b, tenantId: req.user.tenantId, createdById: req.user.id }, include: { _count: { select: { robots: true } } } });
  await audit(req, { action: 'SITE_ADDED', entityType: 'SITE', entityId: s.id, entityLabel: s.name, tenantId: s.tenantId, summary: `Added site ${s.name}${s.city ? ` (${s.city})` : ''}` });
  res.status(201).json({ site: siteView(s) });
});

tenantRouter.patch('/sites/:siteId', adminOnly, async (req, res) => {
  const id = intParam(req.params.siteId, 'site');
  const b = siteUpdateBody.parse(req.body);
  const cur = await prisma.site.findFirst({ where: { id, tenantId: req.user.tenantId } });
  if (!cur) throw notFound('Site not found.');
  if (b.name && b.name !== cur.name && (await prisma.site.findFirst({ where: { tenantId: req.user.tenantId, name: b.name } }))) {
    throw conflict(SITE_DUP, { fields: { name: 'Already used.' } });
  }
  const s = await prisma.site.update({ where: { id }, data: b, include: { _count: { select: { robots: true } } } });
  const diff = changes(cur, b);
  if (Object.keys(diff).length) await audit(req, { action: 'SITE_UPDATED', entityType: 'SITE', entityId: id, entityLabel: s.name, tenantId: s.tenantId, details: diff, summary: `Edited site ${s.name}: ${Object.keys(diff).join(', ')}` });
  res.json({ site: siteView(s) });
});

tenantRouter.get('/robots', async (req, res) => {
  const robots = await prisma.robot.findMany({ where: { tenantId: req.user.tenantId }, include: ROBOT_INCLUDE, orderBy: [{ siteId: 'asc' }, { serialNo: 'asc' }] });
  res.json({ robots: robots.map(robotView) });
});

/**
 * One robot's record for the robot panel: master data, warranty, the contracts covering it (without value)
 * and its history while with this tenant (earlier owners are not shown).
 */
tenantRouter.get('/robots/:robotId', async (req, res) => {
  const id = intParam(req.params.robotId, 'robot');
  const tenantId = req.user.tenantId;
  const r = await prisma.robot.findFirst({ where: { id, tenantId }, include: ROBOT_INCLUDE });
  if (!r) throw notFound('Robot not found in your organisation.');
  const [events, links] = await Promise.all([
    prisma.robotAssignment.findMany({ where: { robotId: id, tenantId }, include: { site: { select: { id: true, name: true } }, byUser: { select: { id: true, name: true, role: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50 }),
    prisma.contractRobot.findMany({ where: { robotId: id, contract: { tenantId } }, include: { contract: true } }),
  ]);
  const t = today();
  const contracts = links.map((l) => contractView(l.contract)).map(({ value, notes, createdBy, tenant, robots, ...c }) => c) // eslint-disable-line no-unused-vars
    .sort((a, b) => b.endDate.localeCompare(a.endDate));
  const warrantyDays = r.warrantyUntil ? Math.round((r.warrantyUntil - t) / 864e5) : null;
  res.json({
    robot: robotView(r), warrantyDays, contracts,
    history: events.map((e) => ({ id: e.id, action: e.action, site: e.site, by: e.byUser ? { name: e.byUser.name, mobilise: e.byUser.role === 'SUPER_ADMIN' } : null, at: e.createdAt })),
  });
});

/** Tenant admins can give a robot a friendly name (shown everywhere instead of the serial). */
tenantRouter.patch('/robots/:robotId', adminOnly, async (req, res) => {
  const id = intParam(req.params.robotId, 'robot');
  const { name } = robotNameBody.parse(req.body);
  const cur = await prisma.robot.findFirst({ where: { id, tenantId: req.user.tenantId } });
  if (!cur) throw notFound('Robot not found in your organisation.');
  const r = await prisma.robot.update({ where: { id }, data: { name }, include: ROBOT_INCLUDE });
  if ((cur.name || null) !== (name || null)) {
    await audit(req, { action: 'ROBOT_RENAMED', entityType: 'ROBOT', entityId: id, entityLabel: r.serialNo, tenantId: req.user.tenantId, details: { name: [cur.name, name] }, summary: name ? `Named ${r.serialNo} "${name}"` : `Cleared the name of ${r.serialNo}` });
  }
  res.json({ robot: robotView(r) });
});

/** Anyone on the tenant can record upkeep: a part cleaned or replaced, a tank emptied or refilled. */
tenantRouter.post('/robots/:robotId/maintenance', async (req, res) => {
  const id = intParam(req.params.robotId, 'robot');
  const b = upkeepBody.parse(req.body);
  const spec = UPKEEP[b.component];
  if (!spec) throw badRequest('Unknown component.', { fields: { component: 'Unknown component.' } });
  if (!spec.actions.includes(b.action)) throw badRequest(`${spec.name} cannot be ${ACTION_PAST[b.action]}.`, { fields: { action: 'Not allowed for this component.' } });
  const r = await prisma.robot.findFirst({ where: { id, tenantId: req.user.tenantId } });
  if (!r) throw notFound('Robot not found in your organisation.');
  const log = await recordUpkeep(req.user, r, b);
  await audit(req, {
    action: 'UPKEEP_RECORDED', entityType: 'ROBOT', entityId: id, entityLabel: r.serialNo, tenantId: r.tenantId,
    details: { component: b.component, action: b.action, ...(b.note ? { note: b.note } : {}) },
    summary: `${spec.name} ${ACTION_PAST[b.action]} on ${r.name || r.serialNo}`,
  });
  res.status(201).json({ entry: logView(log) });
});

/** Upkeep history for the tenant, newest first; ?robotId= narrows to one robot, ?limit= (default 100, max 500). */
tenantRouter.get('/maintenance', async (req, res) => {
  const where = { tenantId: req.user.tenantId };
  if (req.query.robotId) where.robotId = intParam(req.query.robotId, 'robot');
  const take = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
  const logs = await prisma.maintenanceLog.findMany({ where, include: LOG_INCLUDE, orderBy: [{ at: 'desc' }, { id: 'desc' }], take });
  res.json({ entries: logs.map(logView) });
});

/** Maps the tenant's robots to one of its sites, or unmaps them (siteId: null). */
tenantRouter.post('/robots/map', adminOnly, async (req, res) => {
  const { robotIds, siteId } = robotMapBody.parse(req.body);
  const ids = [...new Set(robotIds)];
  const tenantId = req.user.tenantId;
  let site = null;
  if (siteId) {
    site = await prisma.site.findFirst({ where: { id: siteId, tenantId } });
    if (!site) throw badRequest('That site does not belong to your organisation.');
    if (site.status !== 'ACTIVE') throw conflict('This site is inactive. Activate it before adding robots.');
  }
  const robots = await prisma.robot.findMany({ where: { id: { in: ids }, tenantId } });
  if (robots.length !== ids.length) throw notFound('One or more robots are not assigned to your organisation.');
  const changing = robots.filter((r) => r.siteId !== siteId);
  await prisma.$transaction([
    ...changing.flatMap((r) => [
      ...(r.siteId ? [prisma.robotAssignment.create({ data: { robotId: r.id, action: 'UNMAPPED_SITE', tenantId, siteId: r.siteId, byUserId: req.user.id } })] : []),
      ...(siteId ? [prisma.robotAssignment.create({ data: { robotId: r.id, action: 'MAPPED_SITE', tenantId, siteId, byUserId: req.user.id } })] : []),
    ]),
    prisma.robot.updateMany({ where: { id: { in: changing.map((r) => r.id) } }, data: { siteId } }),
  ]);
  const out = await prisma.robot.findMany({ where: { id: { in: ids } }, include: ROBOT_INCLUDE, orderBy: { serialNo: 'asc' } });
  if (changing.length) {
    await audit(req, {
      action: site ? 'ROBOTS_MAPPED' : 'ROBOTS_UNMAPPED', entityType: site ? 'SITE' : 'ROBOT', entityId: site?.id ?? (changing.length === 1 ? changing[0].id : null),
      entityLabel: site?.name ?? (changing.length === 1 ? changing[0].serialNo : `${changing.length} robots`), tenantId,
      summary: site ? `Mapped ${serialList(changing)} to ${site.name}` : `Removed ${serialList(changing)} from their site`, details: { robots: changing.map((r) => r.serialNo) },
    });
  }
  res.json({ robots: out.map(robotView), changed: changing.length });
});

/** Deletes a site that has no robots (move them to another site or unmap them first). */
tenantRouter.delete('/sites/:siteId', adminOnly, async (req, res) => {
  const id = intParam(req.params.siteId, 'site');
  const s = await prisma.site.findFirst({ where: { id, tenantId: req.user.tenantId }, include: { _count: { select: { robots: true } } } });
  if (!s) throw notFound('Site not found.');
  if (s._count.robots) throw conflict(`${s.name} still has ${s._count.robots} robot${s._count.robots > 1 ? 's' : ''}. Move or unmap ${s._count.robots > 1 ? 'them' : 'it'} first.`);
  await prisma.site.delete({ where: { id } });
  await audit(req, { action: 'SITE_DELETED', entityType: 'SITE', entityId: id, entityLabel: s.name, tenantId: s.tenantId, summary: `Deleted site ${s.name}` });
  res.json({ deleted: { id, name: s.name } });
});

/** The tenant's own AMC/CMC contracts (read-only; Mobilise manages them). */
tenantRouter.get('/contracts', async (req, res) => {
  const rows = await prisma.contract.findMany({
    where: { tenantId: req.user.tenantId }, include: { ...CONTRACT_INCLUDE, createdBy: false }, orderBy: [{ endDate: 'desc' }, { id: 'desc' }],
  });
  res.json({ contracts: rows.map((c) => { const { value, notes, createdBy, ...v } = contractView(c); return v; }) }); // eslint-disable-line no-unused-vars
});

/** The fleet dashboard's data, built from stored telemetry (lib/fleetSnapshot.js). */
tenantRouter.get('/fleet', async (req, res) => {
  res.json(await fleetSnapshot(req.user.tenantId));
});

/** Polled every few seconds while the dashboard is live: what changed since ?since=<ISO time>. */
tenantRouter.get('/fleet/live', async (req, res) => {
  res.json(await fleetLive(req.user.tenantId, req.query.since ? new Date(String(req.query.since)) : null));
});
