// /api/tenant: the signed-in tenant's own sites and robots.
// Everyone in the tenant can read; only TENANT_ADMIN can add/edit sites and map robots to sites.

import { Router } from 'express';
import { prisma } from '../db.js';
import { requireRole, requireUser } from '../auth.js';
import { badRequest, conflict, intParam, notFound } from '../lib/http.js';
import { ROBOT_INCLUDE, robotView } from '../lib/robots.js';
import { robotMapBody, siteBody, siteUpdateBody } from '../lib/schemas.js';
import { CONTRACT_INCLUDE, contractView } from '../lib/contracts.js';
import { audit, changes } from '../lib/audit.js';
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
