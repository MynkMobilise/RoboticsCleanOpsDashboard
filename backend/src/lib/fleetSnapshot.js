// Builds the fleet dashboard's data (the GET /api/fleet shape in docs/api-contract.md) from stored telemetry,
// for one tenant. Ids sent to the browser: sites "S<id>", robots by serial number, tasks "T<id>", faults "F<id>".

import { prisma } from '../db.js';
import { today } from './contracts.js';
import { FAULT_TYPES } from '../telemetry/catalog.js';
import { dayDate, dayFraction, dayKey, timeZone } from '../telemetry/store.js';

/** Part counters with whole hours, as the robot would report them. */
const compView = (c) => Object.fromEntries(Object.entries(c || {}).map(([k, v]) => [k, v.used == null ? v : { ...v, used: Math.round(v.used) }]));

const DAY = 864e5;
const iso = (d) => (d ? d.toISOString().slice(0, 10) : null);
const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false });
const daysAgo = (d, now) => Math.round((dayDate(now) - dayDate(d)) / DAY);

/** The tenant's robots at active sites, with the site and stored state. */
async function fleetRobots(tenantId) {
  return prisma.robot.findMany({
    where: { tenantId, siteId: { not: null }, status: { not: 'RETIRED' }, site: { status: 'ACTIVE' } },
    include: { site: true, state: true }, orderBy: { serialNo: 'asc' },
  });
}

/** Changes whenever robots, sites or maps change, so the browser knows to reload the whole snapshot. */
const fleetKey = (robots) => robots.filter((r) => r.state).map((r) => `${r.id}:${r.siteId}:${r.state.mapKey}:${r.name || ''}:${r.status}`).join('|');

const taskView = (t, serial) => ({ id: `T${t.id}`, rid: serial, zoneId: t.zoneId, mode: t.mode, sched: t.startedAt || t.scheduledAt, dur: t.durationMin, status: t.status, reason: t.reason });
const robotLive = (r, doneToday) => {
  const s = r.state;
  return {
    id: r.serialNo, status: s.status, battery: s.battery, x: s.x, y: s.y, progress: s.progress, zoneId: s.zoneId, floorKey: s.mapKey,
    taskId: s.taskId ? `T${s.taskId}` : null, faultId: s.faultId ? `F${s.faultId}` : null, mode: s.mode,
    cleanW: s.cleanWater, dirtyW: s.dirtyWater, dust: s.dust, cycles: s.cycles, lowStops: s.lowStops, lastSeen: s.lastSeenAt, comp: compView(s.components),
    ...(doneToday !== undefined ? { doneToday } : {}),
  };
};
const faultView = (f, serial, now, fallbackZone) => ({
  id: `F${f.id}`, rid: serial, day: daysAgo(f.startedAt, now), code: f.code, type: f.type, zoneId: f.zoneId || fallbackZone,
  dur: f.open ? Math.max(1, Math.round((now - f.startedAt) / 6e4)) : f.durationMin, time: hhmm.format(f.startedAt), open: f.open,
});

export async function fleetSnapshot(tenantId, now = new Date()) {
  const [all, sites, unmapped] = await Promise.all([
    fleetRobots(tenantId),
    prisma.site.findMany({ where: { tenantId }, include: { maps: { orderBy: [{ buildingIndex: 'asc' }, { id: 'asc' }] } }, orderBy: { name: 'asc' } }),
    prisma.robot.count({ where: { tenantId, siteId: null, status: { not: 'RETIRED' } } }),
  ]);
  const robots = all.filter((r) => r.state);
  const zones = new Set(), floors = [];
  const activeSites = sites.filter((s) => s.status === 'ACTIVE');
  const usedSites = activeSites.filter((s) => robots.some((r) => r.siteId === s.id));
  for (const s of usedSites) {
    for (const m of s.maps) {
      m.zones.forEach((z) => zones.add(z.id));
      floors.push({ key: m.mapKey, mapId: m.mapKey, site: `S${s.id}`, siteShort: s.code || s.name, buildingIndex: m.buildingIndex, building: m.building, floor: m.floor, label: m.label, dock: { x: m.dockX, y: m.dockY }, zones: m.zones });
    }
  }
  const placed = robots.filter((r) => floors.some((f) => f.key === r.state.mapKey));
  const ids = placed.map((r) => r.id), serial = Object.fromEntries(placed.map((r) => [r.id, r.serialNo]));
  const firstZone = Object.fromEntries(placed.map((r) => [r.id, floors.find((f) => f.key === r.state.mapKey).zones[0].id]));
  const since = new Date(dayDate(now).getTime() - 29 * DAY);
  const startOfDay = new Date(now.getTime() - dayFraction(now) * DAY);

  const [tasks, faults, days, events, contracts] = await Promise.all([
    prisma.cleaningTask.findMany({ where: { robotId: { in: ids }, OR: [{ scheduledAt: { gte: startOfDay } }, { status: { in: ['running', 'upcoming'] } }] }, orderBy: { scheduledAt: 'asc' } }),
    prisma.robotFault.findMany({ where: { robotId: { in: ids }, OR: [{ startedAt: { gte: new Date(startOfDay.getTime() - 29 * DAY) } }, { open: true }] }, orderBy: { startedAt: 'asc' } }),
    prisma.robotDailyStat.findMany({ where: { robotId: { in: ids }, day: { gte: since } } }),
    prisma.robotEvent.findMany({ where: { robotId: { in: ids } }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: 60 }),
    prisma.contract.findMany({ where: { tenantId }, include: { robots: { select: { robotId: true } } }, orderBy: [{ startDate: 'desc' }, { id: 'desc' }] }),
  ]);

  const t0 = today(now), cover = {};
  for (const c of contracts) for (const { robotId } of c.robots) {
    const cur = cover[robotId], live = c.startDate <= t0 && c.endDate >= t0;
    if (!cur || (live && !(cur.startDate <= t0 && cur.endDate >= t0))) cover[robotId] = c;
  }
  const amc = (c) => {
    if (!c) return null;
    const start = c.startDate, end = new Date(c.endDate.getTime() + DAY - 1), visits = Math.max(1, c.pmVisits), gap = (end - start) / visits;
    return { type: c.type, no: c.contractNo, start, end, provider: c.provider || '—', done: c.pmVisitsDone, visits, next: c.pmVisitsDone < visits ? new Date(start.getTime() + (c.pmVisitsDone + 1) * gap) : null, scope: c.scope || '' };
  };

  const frac = dayFraction(now), history = {};
  for (const r of placed) {
    const byDay = Object.fromEntries(days.filter((d) => d.robotId === r.id).map((d) => [iso(d.day), d]));
    history[r.serialNo] = Array.from({ length: 30 }, (_, k) => {
      const d = byDay[dayKey(new Date(now.getTime() - k * DAY))] || {};
      const hrs = k === 0 ? 24 * frac : 24, run = d.runH || 0, charge = d.chargeH || 0, fault = d.faultH || 0, off = d.offlineH || 0;
      return {
        sched: d.scheduled || 0, comp: d.completed || 0, stop: d.stopped || 0, miss: d.missed || 0, area: Math.round(d.areaM2 || 0), run, charge, fault, off, hrs,
        idle: Math.max(0, hrs - run - charge - fault - off), batt: Math.round(d.batteryPct || 0), cycles: d.cycles || 0, lowStops: d.lowStops || 0, water: Math.round(d.waterL || 0), disc: d.disconnects || 0,
      };
    });
  }
  const todayKey = dayKey(now);
  return {
    generatedAt: now, sample: false, real: true, telemetry: process.env.TELEMETRY_SOURCE || 'simulator',
    sites: usedSites.map((s) => ({ id: `S${s.id}`, dbId: s.id, name: s.name, buildings: [...new Set(s.maps.map((m) => m.building))].map((name) => ({ name })) })),
    floors,
    robots: placed.map((r) => ({
      ...robotLive(r, tasks.filter((t) => t.robotId === r.id && t.status === 'completed' && t.endedAt && dayKey(t.endedAt) === todayKey).length),
      dbId: r.id, name: r.name || r.serialNo, model: r.model, site: `S${r.siteId}`, slot: r.state.slot, fw: r.state.firmware || '—', maintenance: r.status === 'MAINTENANCE',
      amc: amc(cover[r.id]), keenonStates: r.state.keenonStates || null,
    })),
    tasks: tasks.filter((t) => zones.has(t.zoneId)).map((t) => taskView(t, serial[t.robotId])),
    faults: faults.map((f) => faultView(f, serial[f.robotId], now, null)).map((f, i) => (zones.has(f.zoneId) ? f : { ...f, zoneId: firstZone[faults[i].robotId] })),
    history,
    events: events.map((e) => ({ t: e.at, rid: serial[e.robotId], msg: e.message })),
    faultTypes: FAULT_TYPES,
    fleetKey: fleetKey(all),
    counts: {
      sites: sites.length, activeSites: activeSites.length, emptySites: activeSites.filter((s) => !all.some((r) => r.siteId === s.id)).length,
      unmappedRobots: unmapped, robotsOnInactiveSites: await prisma.robot.count({ where: { tenantId, siteId: { not: null }, status: { not: 'RETIRED' }, site: { status: 'INACTIVE' } } }),
      awaitingData: all.length - placed.length,
    },
  };
}

/** What changed since the browser's last poll: every robot's state, tasks and faults touched since then, new events. */
export async function fleetLive(tenantId, since, now = new Date()) {
  const all = await fleetRobots(tenantId);
  const robots = all.filter((r) => r.state);
  const ids = robots.map((r) => r.id), serial = Object.fromEntries(robots.map((r) => [r.id, r.serialNo]));
  const from = since && !Number.isNaN(since.getTime()) ? since : new Date(now.getTime() - 60e3);
  const [tasks, faults, events] = await Promise.all([
    prisma.cleaningTask.findMany({ where: { robotId: { in: ids }, updatedAt: { gte: from } } }),
    prisma.robotFault.findMany({ where: { robotId: { in: ids }, OR: [{ createdAt: { gte: from } }, { resolvedAt: { gte: from } }] } }),
    prisma.robotEvent.findMany({ where: { robotId: { in: ids }, at: { gte: from } }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: 60 }),
  ]);
  return {
    at: now, fleetKey: fleetKey(all),
    robots: robots.map((r) => robotLive(r)),
    tasks: tasks.map((t) => taskView(t, serial[t.robotId])),
    faults: faults.map((f) => faultView(f, serial[f.robotId], now, null)),
    events: events.map((e) => ({ t: e.at, rid: serial[e.robotId], msg: e.message })),
  };
}
