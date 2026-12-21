// /api/tenant/reports: CSV downloads of the stored telemetry for any date range (up to a year),
// for everyone in the tenant. Days follow TELEMETRY_TZ; times are written in that zone too.

import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireRole, requireUser } from '../auth.js';
import { badRequest } from '../lib/http.js';
import { dayKey, timeZone } from '../telemetry/store.js';

export const tenantReportsRouter = Router();
tenantReportsRouter.use(requireUser, requireRole('TENANT_ADMIN', 'TENANT_USER'));

const DAY = 864e5;
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
const query = z.object({ from: ymd.optional(), to: ymd.optional(), site: z.coerce.number().int().positive().optional(), robot: z.coerce.number().int().positive().optional() });

/** Parses ?from&to&site; defaults to the last 30 days. */
function range(req) {
  const q = query.parse(req.query);
  const to = q.to || dayKey(), from = q.from || dayKey(new Date(Date.now() - 29 * DAY));
  const a = new Date(`${from}T00:00:00Z`), b = new Date(`${to}T00:00:00Z`);
  if (b < a) throw badRequest('The end date is before the start date.', { fields: { to: 'Before the start date.' } });
  if ((b - a) / DAY > 366) throw badRequest('Choose at most one year.', { fields: { from: 'Range too long.' } });
  return { from, to, a, b, site: q.site, robot: q.robot };
}

const cell = (v) => {
  if (v == null) return '';
  const s = typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v);
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s;
};
const fmtTime = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const at = (d) => (d ? fmtTime.format(d).replace(',', '') : '');

function sendCsv(res, name, { from, to }, header, rows) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}_${from}_to_${to}.csv"`);
  res.send('\ufeff' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n');
}

/** The tenant's robots (optionally one site or one robot), including ones no longer at a site, with their site name. */
async function robotsOf(req, site, robot) {
  const robots = await prisma.robot.findMany({ where: { tenantId: req.user.tenantId, ...(site ? { siteId: site } : {}), ...(robot ? { id: robot } : {}) }, include: { site: { select: { name: true } } } });
  return Object.fromEntries(robots.map((r) => [r.id, r]));
}

tenantReportsRouter.get('/daily.csv', async (req, res) => {
  const r = range(req), robots = await robotsOf(req, r.site, r.robot);
  const rows = await prisma.robotDailyStat.findMany({ where: { robotId: { in: Object.keys(robots).map(Number) }, day: { gte: r.a, lte: r.b } }, orderBy: [{ day: 'asc' }, { robotId: 'asc' }] });
  const today = dayKey();
  sendCsv(res, 'daily-robot-stats', r,
    ['Date', 'Robot', 'Serial no.', 'Site', 'Tasks scheduled', 'Completed', 'Stopped', 'Missed', 'Area cleaned (m2)', 'Cleaning h', 'Charging h', 'Fault h', 'Offline h', 'Idle h', 'Utilization %', 'Battery used %', 'Charge cycles', 'Low-battery stops', 'Water used (L)', 'Disconnects'],
    rows.map((d) => {
      const x = robots[d.robotId], hrs = d.day.toISOString().slice(0, 10) === today ? null : 24;
      return [d.day.toISOString().slice(0, 10), x.name || x.serialNo, x.serialNo, x.site?.name || '', d.scheduled, d.completed, d.stopped, d.missed, d.areaM2, d.runH, d.chargeH, d.faultH, d.offlineH,
        hrs == null ? '' : Math.max(0, hrs - d.runH - d.chargeH - d.faultH - d.offlineH), (d.runH / 12) * 100, d.batteryPct, d.cycles, d.lowStops, d.waterL, d.disconnects];
    }));
});

tenantReportsRouter.get('/tasks.csv', async (req, res) => {
  const r = range(req), robots = await robotsOf(req, r.site, r.robot);
  const rows = await prisma.cleaningTask.findMany({
    where: { robotId: { in: Object.keys(robots).map(Number) }, scheduledAt: { gte: new Date(r.a.getTime() - DAY), lt: new Date(r.b.getTime() + 2 * DAY) } },
    orderBy: { scheduledAt: 'asc' },
  });
  const zones = await zoneNames(req.user.tenantId);
  sendCsv(res, 'cleaning-tasks', r,
    ['Work order', 'Robot', 'Serial no.', 'Site', 'Zone', 'Mode', 'Scheduled', 'Started', 'Ended', 'Planned min', 'Status', 'Reason', 'Area cleaned (m2)'],
    rows.filter((t) => { const k = dayKey(t.scheduledAt); return k >= r.from && k <= r.to; })
      .map((t) => { const x = robots[t.robotId]; return [`T${t.id}`, x.name || x.serialNo, x.serialNo, x.site?.name || '', zones[t.zoneId] || t.zoneId, t.mode, at(t.scheduledAt), at(t.startedAt), at(t.endedAt), t.durationMin, t.status, t.reason, t.areaM2]; }));
});

tenantReportsRouter.get('/faults.csv', async (req, res) => {
  const r = range(req), robots = await robotsOf(req, r.site, r.robot);
  const rows = await prisma.robotFault.findMany({ where: { robotId: { in: Object.keys(robots).map(Number) }, startedAt: { gte: new Date(r.a.getTime() - DAY), lt: new Date(r.b.getTime() + 2 * DAY) } }, orderBy: { startedAt: 'asc' } });
  const zones = await zoneNames(req.user.tenantId);
  sendCsv(res, 'faults', r,
    ['Fault', 'Robot', 'Serial no.', 'Site', 'Code', 'Description', 'Zone', 'Started', 'Resolved', 'Downtime (min)', 'Open'],
    rows.filter((f) => { const k = dayKey(f.startedAt); return k >= r.from && k <= r.to; })
      .map((f) => { const x = robots[f.robotId]; return [`F${f.id}`, x.name || x.serialNo, x.serialNo, x.site?.name || '', f.code, f.type, zones[f.zoneId] || f.zoneId, at(f.startedAt), at(f.resolvedAt), f.open ? Math.round((Date.now() - f.startedAt) / 6e4) : f.durationMin, f.open ? 'yes' : 'no']; }));
});

/** Most task rows the task log returns at once; the CSV download has every row. */
const TASK_LIMIT = 2000;
const taskQuery = z.object({ days: z.coerce.number().int().min(1).max(366).default(7), site: z.coerce.number().int().positive().optional(), robot: z.string().max(80).optional() });

/**
 * GET /api/tenant/reports/tasks?days=7&site=&robot=<serial>: the task log for the last `days` days (today included),
 * newest first, as the dashboard shows tasks (ids T<id>, robots by serial number).
 */
tenantReportsRouter.get('/tasks', async (req, res) => {
  const q = taskQuery.parse(req.query);
  const robots = Object.values(await robotsOf(req, q.site)).filter((r) => !q.robot || r.serialNo === q.robot.toUpperCase());
  const from = new Date(`${dayKey(new Date(Date.now() - (q.days - 1) * DAY))}T00:00:00Z`);
  const serial = Object.fromEntries(robots.map((r) => [r.id, r.serialNo]));
  const rows = await prisma.cleaningTask.findMany({
    where: { robotId: { in: robots.map((r) => r.id) }, scheduledAt: { gte: new Date(from.getTime() - DAY) } },
    orderBy: { scheduledAt: 'desc' }, take: TASK_LIMIT * 2,
  });
  const inRange = rows.filter((t) => dayKey(t.scheduledAt) >= from.toISOString().slice(0, 10));
  res.json({
    from: from.toISOString().slice(0, 10), total: inRange.length, truncated: inRange.length > TASK_LIMIT || rows.length === TASK_LIMIT * 2,
    tasks: inRange.slice(0, TASK_LIMIT).map((t) => ({
      id: `T${t.id}`, rid: serial[t.robotId], zoneId: t.zoneId, mode: t.mode, sched: t.startedAt || t.scheduledAt, dur: t.durationMin,
      status: t.status, reason: t.reason, area: t.areaM2, startedAt: t.startedAt, endedAt: t.endedAt,
    })),
  });
});

async function zoneNames(tenantId) {
  const maps = await prisma.siteMap.findMany({ where: { site: { tenantId } }, select: { zones: true } });
  return Object.fromEntries(maps.flatMap((m) => m.zones.map((z) => [z.id, z.name])));
}
