// Telemetry source for TELEMETRY_SOURCE=keenon: polls the Keenon cloud API for robots that have a Keenon
// device ID (set in the robot master) and writes what it reads through store.js, like the simulator does.
// Live state every tick; task history every KEENON_TASK_SECONDS. Day totals are built from both.

import { prisma } from '../../db.js';
import * as S from '../store.js';
import { COMPS, dockPos } from '../catalog.js';
import { placeOn, tick as simTick } from '../simulator.js';
import { keenonConfig } from './config.js';
import { robotStatus, robotTasks } from './client.js';
import { robotFromKeenon, statusOf, taskFromKeenon } from './mapping.js';

const lastTasks = new Map(); // robot id -> ms of the last task sync
let lastWarn = 0;
const warn = (m) => { if (Date.now() - lastWarn > 60e3) { lastWarn = Date.now(); console.warn(`[keenon] ${m}`); } };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const BACKFILL_DAYS = () => Number(process.env.KEENON_BACKFILL_DAYS || 30);

const freshComps = () => Object.fromEntries(COMPS.map((c) => [c.k, c.life ? { cleaned: 0, used: 0, installed: 0 } : { cleaned: 0 }]));
const zoneFor = (map, areaId, areaName, fallback) => {
  const zs = map?.zones || [];
  const z = (areaName && zs.find((x) => x.name.toLowerCase() === String(areaName).toLowerCase()))
    || (areaId != null && zs.find((x) => x.id === String(areaId) || x.id.endsWith(`-${areaId}`)));
  return z?.id || fallback || zs[0]?.id || null;
};
const MESSAGES = { cleaning: (z) => `Cleaning in ${z}`, transit: (z) => `Heading to ${z}`, charging: () => 'Docked for charging', idle: () => 'On standby', offline: () => 'Connection lost' };

/** One poll: live state for every linked robot, then task history where it is due. */
export async function tick(dt, now = new Date()) {
  const c = keenonConfig();
  if (c.simulateUnlinked) await simTick(dt, now, { keenonDeviceId: null });
  const robots = await prisma.robot.findMany({
    where: { keenonDeviceId: { not: null }, siteId: { not: null }, status: { not: 'RETIRED' }, site: { status: 'ACTIVE' }, tenantId: { not: null } },
    include: { site: true, state: true },
  });
  if (!robots.length) return 0;
  let rows;
  try { rows = (await robotStatus(robots.map((r) => r.keenonDeviceId), c)).map(robotFromKeenon); }
  catch (e) { warn(`status poll failed: ${e.message}`); return 0; }
  const byDevice = new Map(rows.map((k) => [k.deviceId, k]));
  for (const r of robots) {
    try {
      await stepRobot(r, byDevice.get(r.keenonDeviceId), now, dt, c);
      if (now.getTime() - (lastTasks.get(r.id) || 0) >= c.taskSeconds * 1000) {
        await syncTasks(r, now, c, !lastTasks.has(r.id));
        lastTasks.set(r.id, now.getTime());
      }
    } catch (e) { warn(`robot ${r.serialNo}: ${e.message}`); }
  }
  return robots.length;
}

async function stepRobot(r, k, now, dt, c) {
  let st = r.state;
  const h = dt / 3600, inc = {}, events = [];
  // first sight, or moved to another site: put it on one of the site's maps
  let place = null;
  if (!st || st.siteId !== r.siteId) {
    const { map, slot } = await placeOn(r.site, r.id);
    const d = dockPos(map, slot);
    place = { siteId: r.siteId, mapKey: map.mapKey, slot, zoneId: map.zones[0].id, x: d.x, y: d.y, progress: 0, taskId: null };
    if (st) events.push(`Moved to ${r.site.name}`);
  }
  const mapKey = place?.mapKey || st.mapKey;
  const map = await prisma.siteMap.findUnique({ where: { mapKey } });

  if (!k) {
    // not in Keenon's answer: offline once it has been quiet for a while
    if (!st) await S.saveState(r.id, { ...place, status: 'offline', battery: 0, components: freshComps(), sim: { day: S.dayKey(now) }, lastSeenAt: new Date(0) });
    else if (place || (st.status !== 'offline' && now - st.lastSeenAt > c.offlineAfterSeconds * 1000)) {
      await S.updateState(r.id, { ...place, status: 'offline' });
      await S.addToDay(r.id, S.dayDate(now), { disconnects: st.status !== 'offline' ? 1 : 0 });
      await S.logEvent(r.id, 'Not reported by Keenon, marked offline', now);
    } else if (st.status === 'offline') await S.addToDay(r.id, S.dayDate(now), { offlineH: h });
    return;
  }

  const prev = st ? { ...st, ...place } : { ...place, status: 'offline', battery: k.battery ?? 0, cycles: 0, faultId: null };
  const status = r.status === 'MAINTENANCE' ? 'offline' : statusOf(k, c.stateMap);
  const s = {
    siteId: r.siteId, mapKey, slot: prev.slot ?? 0, status,
    battery: k.battery ?? prev.battery ?? 0, cleanWater: k.cleanWater ?? prev.cleanWater ?? 0, dirtyWater: k.dirtyWater ?? prev.dirtyWater ?? 0, dust: k.dust ?? prev.dust ?? 0,
    cycles: k.cycles ?? prev.cycles ?? 0, lowStops: prev.lowStops ?? 0, firmware: k.firmware ?? prev.firmware ?? null, mode: k.mode ?? prev.mode ?? null,
    progress: k.progress !== undefined ? k.progress / 100 : status === 'cleaning' ? prev.progress ?? 0 : 0,
    zoneId: zoneFor(map, k.areaId, k.areaName, prev.zoneId), faultId: prev.faultId ?? null, taskId: prev.taskId ?? null,
  };
  if (k.x !== undefined && k.y !== undefined) { s.x = clamp(k.x * c.posScale + c.posX0, 0, 60); s.y = clamp(k.y * c.posScale + c.posY0, 0, 36); }
  else if (status === 'charging' || status === 'idle') { const d = dockPos(map, s.slot); s.x = d.x; s.y = d.y; }
  else { s.x = prev.x ?? 0; s.y = prev.y ?? 0; }
  if (k.taskId) s.taskId = (await prisma.cleaningTask.findUnique({ where: { externalId: String(k.taskId) }, select: { id: true } }))?.id ?? null;
  else if (status !== 'cleaning' && status !== 'transit') s.taskId = null;

  // faults follow the robot's error code
  const fault = s.faultId ? await prisma.robotFault.findUnique({ where: { id: s.faultId } }) : null;
  if (fault && (status !== 'fault' || (k.errorCode && fault.code !== k.errorCode))) { await S.closeFault(fault.id, now); s.faultId = null; events.push('Fault cleared'); }
  if (status === 'fault' && !s.faultId) {
    const code = (k.errorCode || 'KEENON').slice(0, 16), type = String(k.errorText || 'Fault reported by robot').slice(0, 120);
    s.faultId = (await S.openFault({ robotId: r.id, code, type, zoneId: s.zoneId, startedAt: now })).id;
    events.push(`Fault ${code}: ${type}`);
  }

  // parts wear while cleaning; a new day adds a day to every part
  const comps = structuredClone(st?.components || freshComps());
  if (status === 'cleaning') for (const cdef of COMPS) if (cdef.life && comps[cdef.k]) comps[cdef.k].used = (comps[cdef.k].used || 0) + h;
  S.rollDays(comps, st?.sim?.day, S.dayKey(now));

  // day totals
  if (st) {
    if (status === 'cleaning' || status === 'transit') inc.runH = h;
    if (status === 'charging') inc.chargeH = h;
    if (status === 'fault') inc.faultH = h;
    if (status === 'offline') inc.offlineH = h;
    if (status === 'offline' && st.status !== 'offline') inc.disconnects = 1;
    if (status !== 'charging' && st.battery > s.battery) inc.batteryPct = st.battery - s.battery;
    if (k.cycles !== undefined && st.cycles < k.cycles) inc.cycles = k.cycles - st.cycles;
    if (st.status !== status) {
      if (st.status === 'offline') events.push('Back online');
      const zn = map?.zones.find((z) => z.id === s.zoneId)?.name || 'zone';
      if (status !== 'fault') events.push(MESSAGES[status](zn));
    }
  }

  if (st) await S.keepUpkeep(r.id, st, s, comps);
  await S.saveState(r.id, {
    ...s, components: comps, keenonStates: k.states, sim: { day: S.dayKey(now) },
    lastSeenAt: status === 'offline' ? st?.lastSeenAt ?? new Date(0) : k.reportedAt || now,
  });
  await S.addToDay(r.id, S.dayDate(now), inc);
  for (const m of events) await S.logEvent(r.id, m, now);
}

/** Task history: new tasks count as scheduled; finished ones add to the day they ended. */
async function syncTasks(r, now, c, first) {
  const from = new Date(now.getTime() - (first ? BACKFILL_DAYS() : 2) * 864e5), to = new Date(now.getTime() + 864e5);
  const st = await prisma.robotState.findUnique({ where: { robotId: r.id } });
  const map = st?.mapKey ? await prisma.siteMap.findUnique({ where: { mapKey: st.mapKey } }) : null;
  for (const raw of await robotTasks(r.keenonDeviceId, from, to, c)) {
    const t = taskFromKeenon(raw, c.taskStatusMap);
    if (!t.externalId) continue;
    const old = await prisma.cleaningTask.findUnique({ where: { externalId: t.externalId } });
    if (old && old.status === t.status && (old.areaM2 ?? null) === t.areaM2) continue;
    const { areaId, areaName, ...data } = t;
    await S.saveTask({ ...data, robotId: r.id, siteId: r.siteId, mapKey: st?.mapKey ?? null, zoneId: zoneFor(map, areaId, areaName, old?.zoneId) });
    if (!old) await S.addToDay(r.id, S.dayDate(t.scheduledAt), { scheduled: 1 });
    if (['completed', 'stopped', 'missed'].includes(t.status) && old?.status !== t.status) {
      const area = t.status === 'completed' ? t.areaM2 || 0 : 0;
      await S.addToDay(r.id, S.dayDate(t.endedAt || t.scheduledAt), {
        [t.status]: 1, areaM2: area, waterL: area * 0.035,
        ...(old ? {} : { runH: t.status === 'missed' ? 0 : t.durationMin / 60 }), // history the live poll never saw
      });
    }
  }
}

export const resetKeenonSource = () => lastTasks.clear();
