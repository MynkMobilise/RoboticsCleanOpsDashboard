// AMC/CMC contract helpers: status from dates, the JSON view, and the date filters for each status.

export const EXPIRING_DAYS = 60;
const DAY = 864e5;

const day = (d) => (d ? d.toISOString().slice(0, 10) : null);
/** Today as a UTC midnight Date, to compare with @db.Date columns. */
export const today = (now = new Date()) => new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
const addDays = (d, n) => new Date(d.getTime() + n * DAY);
export const asDate = (s) => new Date(`${s}T00:00:00Z`);

/** UPCOMING (not started), ACTIVE, EXPIRING (ends within 60 days) or EXPIRED, plus whole days left. */
export function contractState(c, now = new Date()) {
  const t = today(now);
  const daysLeft = Math.round((c.endDate - t) / DAY);
  if (c.startDate > t) return { state: 'UPCOMING', daysLeft };
  if (c.endDate < t) return { state: 'EXPIRED', daysLeft };
  return { state: daysLeft <= EXPIRING_DAYS ? 'EXPIRING' : 'ACTIVE', daysLeft };
}

/** Prisma where clause for one status. */
export function stateWhere(state, now = new Date()) {
  const t = today(now), soon = addDays(t, EXPIRING_DAYS);
  switch (state) {
    case 'UPCOMING': return { startDate: { gt: t } };
    case 'EXPIRED': return { endDate: { lt: t } };
    case 'EXPIRING': return { startDate: { lte: t }, endDate: { gte: t, lte: soon } };
    case 'ACTIVE': return { startDate: { lte: t }, endDate: { gt: soon } };
    default: return {};
  }
}

export const CONTRACT_INCLUDE = {
  tenant: { select: { id: true, name: true, code: true } },
  createdBy: { select: { id: true, name: true } },
  robots: { include: { robot: { select: { id: true, serialNo: true, name: true, tenantId: true, status: true, site: { select: { id: true, name: true } } } } }, orderBy: { robotId: 'asc' } },
};

export function contractView(c, now = new Date()) {
  return {
    id: c.id, tenantId: c.tenantId, tenant: c.tenant || null, type: c.type, contractNo: c.contractNo, provider: c.provider,
    startDate: day(c.startDate), endDate: day(c.endDate), pmVisits: c.pmVisits, pmVisitsDone: c.pmVisitsDone,
    value: c.value == null ? null : Number(c.value), scope: c.scope, notes: c.notes,
    ...contractState(c, now),
    robotCount: c.robots ? c.robots.length : c._count?.robots ?? 0,
    robots: c.robots ? c.robots.map((cr) => ({ ...cr.robot, withTenant: cr.robot.tenantId === c.tenantId })) : undefined,
    createdBy: c.createdBy || null, createdAt: c.createdAt, updatedAt: c.updatedAt,
  };
}
