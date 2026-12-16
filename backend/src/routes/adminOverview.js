// /api/admin/overview: platform-wide numbers for the super admin home page.
// Online/offline per robot needs the Keenon API, so it is not here yet.

import { Router } from 'express';
import { prisma } from '../db.js';
import { requireRole, requireUser } from '../auth.js';
import { contractView, stateWhere, today } from '../lib/contracts.js';

export const adminOverviewRouter = Router();
adminOverviewRouter.use(requireUser, requireRole('SUPER_ADMIN'));

const count = (rows, key, val) => rows.find((r) => r[key] === val)?._count._all || 0;

adminOverviewRouter.get('/', async (req, res) => {
  const soon = new Date(Date.now() + 60 * 864e5);
  const [tenantsByStatus, robotsByStatus, assigned, unmapped, users, pending, sites, perTenant, sitesPerTenant, usersPerTenant, mappedPerTenant, warranty, activity, newest] = await Promise.all([
    prisma.tenant.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.robot.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.robot.count({ where: { tenantId: { not: null } } }),
    prisma.robot.count({ where: { tenantId: { not: null }, siteId: null } }),
    prisma.user.count({ where: { tenantId: { not: null } } }),
    prisma.user.count({ where: { tenantId: { not: null }, passwordHash: null, status: 'ACTIVE' } }),
    prisma.site.count(),
    prisma.robot.groupBy({ by: ['tenantId'], where: { tenantId: { not: null } }, _count: { _all: true } }),
    prisma.site.groupBy({ by: ['tenantId'], _count: { _all: true } }),
    prisma.user.groupBy({ by: ['tenantId'], where: { tenantId: { not: null } }, _count: { _all: true } }),
    prisma.robot.groupBy({ by: ['tenantId'], where: { tenantId: { not: null }, siteId: { not: null } }, _count: { _all: true } }),
    prisma.robot.findMany({
      where: { warrantyUntil: { not: null, lte: soon }, status: { not: 'RETIRED' } },
      select: { id: true, serialNo: true, warrantyUntil: true, tenant: { select: { id: true, name: true } } }, orderBy: { warrantyUntil: 'asc' }, take: 20,
    }),
    prisma.robotAssignment.findMany({
      orderBy: { id: 'desc' }, take: 12,
      include: { robot: { select: { id: true, serialNo: true } }, tenant: { select: { id: true, name: true } }, site: { select: { id: true, name: true } }, byUser: { select: { id: true, name: true } } },
    }),
    prisma.tenant.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 5, select: { id: true, name: true, code: true, status: true, createdAt: true } }),
  ]);

  const ids = [...new Set([...perTenant, ...sitesPerTenant, ...usersPerTenant].map((r) => r.tenantId))];
  const names = await prisma.tenant.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, code: true, status: true } });
  const by = (rows, id) => rows.find((r) => r.tenantId === id)?._count._all || 0;
  const tenants = names.map((t) => ({ ...t, robots: by(perTenant, t.id), mapped: by(mappedPerTenant, t.id), sites: by(sitesPerTenant, t.id), users: by(usersPerTenant, t.id) }))
    .sort((a, b) => b.robots - a.robots || a.name.localeCompare(b.name));

  const t0 = today();
  const covered = { contracts: { some: { contract: { startDate: { lte: t0 }, endDate: { gte: t0 } } } } };
  const [expiring, expiredRecent, activeContracts, uncovered] = await Promise.all([
    prisma.contract.findMany({ where: stateWhere('EXPIRING'), include: { tenant: { select: { id: true, name: true, code: true } }, _count: { select: { robots: true } } }, orderBy: { endDate: 'asc' }, take: 20 }),
    prisma.contract.count({ where: { endDate: { lt: t0, gte: new Date(t0.getTime() - 30 * 864e5) } } }),
    prisma.contract.count({ where: { startDate: { lte: t0 }, endDate: { gte: t0 } } }),
    prisma.robot.count({ where: { tenantId: { not: null }, status: { not: 'RETIRED' }, NOT: covered } }),
  ]);

  const robotsTotal = robotsByStatus.reduce((n, r) => n + r._count._all, 0);
  const retired = count(robotsByStatus, 'status', 'RETIRED');
  res.json({
    tenants: { total: count(tenantsByStatus, 'status', 'ACTIVE') + count(tenantsByStatus, 'status', 'SUSPENDED'), active: count(tenantsByStatus, 'status', 'ACTIVE'), suspended: count(tenantsByStatus, 'status', 'SUSPENDED') },
    robots: {
      total: robotsTotal, assigned, inStock: robotsTotal - assigned - (await prisma.robot.count({ where: { tenantId: null, status: 'RETIRED' } })),
      unmapped, maintenance: count(robotsByStatus, 'status', 'MAINTENANCE'), retired,
    },
    users: { total: users, pendingInvites: pending },
    sites: { total: sites },
    perTenant: tenants,
    warrantyExpiring: warranty.map((w) => ({ ...w, warrantyUntil: w.warrantyUntil.toISOString().slice(0, 10) })),
    recentActivity: activity.map((a) => ({ id: a.id, action: a.action, createdAt: a.createdAt, robot: a.robot, tenant: a.tenant, site: a.site, byUser: a.byUser })),
    newestTenants: newest,
    contracts: {
      active: activeContracts, expiredLast30Days: expiredRecent, robotsWithoutContract: uncovered,
      expiring: expiring.map((c) => { const { robots, createdBy, ...v } = contractView(c); return v; }), // eslint-disable-line no-unused-vars
    },
  });
});
