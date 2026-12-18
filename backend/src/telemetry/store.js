// The only way telemetry gets into the database. Every source (the simulator now, the Keenon cloud API later)
// calls these functions, so the screens never depend on where the data came from.

import { prisma } from '../db.js';

/** Calendar days follow the operations time zone (TELEMETRY_TZ, default Asia/Kolkata). */
const TZ = process.env.TELEMETRY_TZ || 'Asia/Kolkata';
const fmtDay = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
/** 'YYYY-MM-DD' of a moment in the operations time zone. */
export const dayKey = (d = new Date()) => fmtDay.format(d);
/** The @db.Date value for that day. */
export const dayDate = (d = new Date()) => new Date(`${dayKey(d)}T00:00:00Z`);
/** Fraction of the local day that has passed (0 to 1). */
export function dayFraction(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return ((Number(p.hour) % 24) * 60 + Number(p.minute)) / 1440;
}
export const timeZone = TZ;

/** Creates or updates a site's floor maps, matched by mapKey. */
export async function saveMaps(siteId, maps, source = 'simulator') {
  for (const m of maps) {
    const data = { siteId, building: m.building, buildingIndex: m.buildingIndex ?? 0, floor: m.floor, label: m.label, dockX: m.dockX, dockY: m.dockY, zones: m.zones, source };
    await prisma.siteMap.upsert({ where: { mapKey: m.mapKey }, create: { mapKey: m.mapKey, ...data }, update: data });
  }
}

/** Writes the robot's latest state (one row per robot). */
export function saveState(robotId, data) {
  return prisma.robotState.upsert({ where: { robotId }, create: { robotId, ...data }, update: data });
}

/** Changes some fields of a robot's existing state. */
export const updateState = (robotId, data) => prisma.robotState.update({ where: { robotId }, data });

/** Creates a task, or updates it by id or by the source's externalId. */
export async function saveTask(data, id) {
  if (id) return prisma.cleaningTask.update({ where: { id }, data });
  if (data.externalId) return prisma.cleaningTask.upsert({ where: { externalId: data.externalId }, create: data, update: data });
  return prisma.cleaningTask.create({ data });
}

export const openFault = (data) => prisma.robotFault.create({ data: { ...data, open: true } });
export const closeFault = (id, resolvedAt = new Date()) => prisma.robotFault.findUnique({ where: { id } }).then((f) => f && prisma.robotFault.update({
  where: { id }, data: { open: false, resolvedAt, durationMin: Math.max(1, Math.round((resolvedAt - f.startedAt) / 6e4)) },
}));

const DAY_FIELDS = ['scheduled', 'completed', 'stopped', 'missed', 'areaM2', 'runH', 'chargeH', 'faultH', 'offlineH', 'batteryPct', 'cycles', 'lowStops', 'waterL', 'disconnects'];
/** Adds to a robot's totals for a day, creating the row if needed. inc: { completed: 1, areaM2: 210, ... } */
export async function addToDay(robotId, day, inc) {
  const data = Object.fromEntries(Object.entries(inc).filter(([k, v]) => DAY_FIELDS.includes(k) && v));
  if (!Object.keys(data).length) return null;
  return prisma.robotDailyStat.upsert({
    where: { robotId_day: { robotId, day } },
    create: { robotId, day, ...data },
    update: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, { increment: v }])),
  });
}
/** Replaces a whole day (backfill from a source that reports daily totals). */
export function setDay(robotId, day, data) {
  return prisma.robotDailyStat.upsert({ where: { robotId_day: { robotId, day } }, create: { robotId, day, ...data }, update: data });
}

export const logEvent = (robotId, message, at = new Date()) => prisma.robotEvent.create({ data: { robotId, message: message.slice(0, 255), at } });

/** Adds the days between two day keys to every part's "days since cleaned" and "days since fitted". */
export function rollDays(comps, fromKey, toKey) {
  const gap = fromKey ? Math.round((Date.parse(toKey) - Date.parse(fromKey)) / 864e5) : 0;
  if (gap > 0) for (const c of Object.values(comps)) { c.cleaned = (c.cleaned || 0) + gap; if (c.installed != null) c.installed += gap; }
  return gap;
}

/**
 * Upkeep recorded (POST /api/tenant/robots/:id/maintenance) while a source was working on a robot wins over
 * the values the source started from. st: the state the source read; s/comps: what it is about to write.
 */
export async function keepUpkeep(robotId, st, s, comps) {
  const cur = await prisma.robotState.findUnique({ where: { robotId }, select: { updatedAt: true, cleanWater: true, dirtyWater: true, dust: true, components: true } });
  if (!cur || cur.updatedAt.getTime() === st.updatedAt?.getTime()) return;
  for (const k of ['cleanWater', 'dirtyWater', 'dust']) if (cur[k] !== st[k]) s[k] = cur[k];
  for (const [k, v] of Object.entries(cur.components || {})) if (JSON.stringify(v) !== JSON.stringify(st.components?.[k])) comps[k] = v;
}
