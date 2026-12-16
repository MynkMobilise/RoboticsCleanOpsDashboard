// Audit log readers. Super admins see everything (/api/admin/audit);
// tenant admins see their own organisation's entries (/api/tenant/audit).

import { Router } from 'express';
import { prisma } from '../db.js';
import { requireRole, requireUser } from '../auth.js';
import { auditListQuery } from '../lib/schemas.js';

const LOGIN_ACTIONS = ['LOGIN', 'LOGOUT'];

function whereFor(f, tenantScope) {
  const and = [];
  if (tenantScope) and.push({ tenantId: tenantScope });
  else if (f.tenant === 'platform') and.push({ tenantId: null });
  else if (f.tenant) and.push({ tenantId: f.tenant });
  if (f.entity) and.push({ entityType: f.entity });
  if (f.action) and.push({ action: f.action });
  else if (f.hideLogins) and.push({ action: { notIn: LOGIN_ACTIONS } });
  if (f.from) and.push({ createdAt: { gte: new Date(`${f.from}T00:00:00+05:30`) } });
  if (f.to) and.push({ createdAt: { lt: new Date(new Date(`${f.to}T00:00:00+05:30`).getTime() + 864e5) } });
  if (f.q) and.push({ OR: [{ summary: { contains: f.q } }, { entityLabel: { contains: f.q } }, { actorName: { contains: f.q } }] });
  return and.length ? { AND: and } : {};
}

const view = (a) => ({
  id: a.id, createdAt: a.createdAt, action: a.action, entityType: a.entityType, entityId: a.entityId, entityLabel: a.entityLabel,
  summary: a.summary, details: a.details, ip: a.ip,
  actor: a.actorId || a.actorName ? { id: a.actorId, name: a.actorName, role: a.actorRole } : null,
  tenant: a.tenant || (a.tenantId ? { id: a.tenantId } : null),
});

async function list(req, res, tenantScope) {
  const f = auditListQuery.parse(req.query);
  const where = whereFor(f, tenantScope);
  const [rows, total, actions] = await Promise.all([
    prisma.auditLog.findMany({ where, include: { tenant: { select: { id: true, name: true } } }, orderBy: { id: 'desc' }, skip: (f.page - 1) * f.pageSize, take: f.pageSize }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({ by: ['action'], where: tenantScope ? { tenantId: tenantScope } : {}, _count: { _all: true }, orderBy: { action: 'asc' } }),
  ]);
  res.json({ entries: rows.map(view), page: f.page, pageSize: f.pageSize, total, actions: actions.map((a) => ({ action: a.action, count: a._count._all })) });
}

export const adminAuditRouter = Router();
adminAuditRouter.use(requireUser, requireRole('SUPER_ADMIN'));
adminAuditRouter.get('/', (req, res) => list(req, res, null));

export const tenantAuditRouter = Router();
tenantAuditRouter.use(requireUser, requireRole('TENANT_ADMIN'));
tenantAuditRouter.get('/', (req, res) => list(req, res, req.user.tenantId));
