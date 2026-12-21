// Built-in telemetry source used until the Keenon cloud API is connected. For every robot working at an
// active site it backfills 30 days of history, then moves it through a realistic day: tasks start when
// scheduled, robots clean, charge, raise and clear faults and drop offline now and then.
// Everything goes through store.js, the same path the Keenon source will use.

import { prisma } from '../db.js';
import * as S from './store.js';
import { COMPS, FAULT_TYPES, MODES, TEMPLATE_ORDER, TEMPLATES, cleanPos, dockPos } from './catalog.js';

const rnd = Math.random;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const MIN = 6e4, DAY = 864e5;
const clamp = (v, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));

/** The site's floor maps, creating placeholder ones (up to 4 floors) when the site has none yet. */
export async function mapsFor(site) {
  const find = () => prisma.siteMap.findMany({ where: { siteId: site.id }, orderBy: [{ buildingIndex: 'asc' }, { id: 'asc' }] });
  let maps = await find();
  if (maps.length) return maps;
  const n = Math.max(1, Math.min(site.floors || 1, 4));
  await S.saveMaps(site.id, Array.from({ length: n }, (_, k) => {
    const floor = k === 0 ? 'G' : String(k), mapKey = `MAP-S${site.id}-1${floor}`;
    const zones = TEMPLATES[TEMPLATE_ORDER[(site.id + k) % TEMPLATE_ORDER.length]].map((z, i) => ({ id: `${mapKey}-A${i + 1}`, name: z[0], x: z[1], y: z[2], w: z[3], h: z[4], area: z[3] * z[4] }));
    const cor = zones.find((z) => /Corridor/.test(z.name));
    return { mapKey, building: 'Main building', buildingIndex: 0, floor, label: k === 0 ? 'Ground floor' : `Floor ${k}`, dockX: 55, dockY: cor.y + cor.h / 2, zones };
  }));
  maps = await find();
  return maps;
}

/** The least busy map of the site, and the next free dock slot on it. */
export async function placeOn(site, robotId) {
  const maps = await mapsFor(site);
  const states = await prisma.robotState.findMany({ where: { mapKey: { in: maps.map((m) => m.mapKey) }, robotId: { not: robotId } }, select: { mapKey: true, slot: true } });
  const n = (k) => states.filter((s) => s.mapKey === k).length;
  const map = [...maps].sort((a, b) => n(a.mapKey) - n(b.mapKey))[0];
  const used = new Set(states.filter((s) => s.mapKey === map.mapKey).map((s) => s.slot));
  let slot = 0; while (used.has(slot)) slot += 1;
  return { map, slot };
}

/** C40 cleaning speed in m²/h (rated up to 1,100); a task lasts as long as its zone takes at this speed. */
const speed = () => 700 + rnd() * 240;
/** Battery used per hour of cleaning: a full charge runs about 6 hours. */
const BATT_PER_H = 100 / 6;
const taskMinutes = (zone) => Math.min(90, Math.max(8, Math.round((zone.area / speed()) * 60)));

const newTask = (r, map, at, extra = {}) => {
  const zone = pick(map.zones);
  return { robotId: r.id, siteId: r.siteId, mapKey: map.mapKey, zoneId: zone.id, mode: pick(MODES), scheduledAt: at, durationMin: taskMinutes(zone), status: 'upcoming', ...extra };
};

const STOP_REASONS = ['Stopped by operator', 'Low battery', 'Fault raised during task', 'Path blocked'];
const MISS_REASONS = ['Robot offline', 'Robot in fault'];

/**
 * Task rows for one past day that add up to that day's stored totals (scheduled, completed, stopped, missed, area),
 * spread between 07:00 and 19:00. midnight: the instant the day starts in TELEMETRY_TZ.
 */
function dayTasks(r, map, midnight, st) {
  const n = st.scheduled || 0;
  if (!n) return [];
  const kinds = [...Array(st.completed || 0).fill('completed'), ...Array(st.stopped || 0).fill('stopped'), ...Array(st.missed || 0).fill('missed')].slice(0, n);
  while (kinds.length < n) kinds.push('completed');
  for (let i = kinds.length - 1; i > 0; i -= 1) { const j = Math.floor(rnd() * (i + 1)); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
  const done = kinds.filter((k) => k === 'completed').length, gap = (12 * 60) / n;
  let areaLeft = Math.round(st.areaM2 || 0), doneLeft = done;
  return kinds.map((status, i) => {
    const at = new Date(midnight + (7 * 60 + i * gap + rnd() * gap * 0.5) * MIN), t = newTask(r, map, at, { status });
    if (status === 'missed') return { ...t, reason: pick(MISS_REASONS) };
    const area = status === 'completed' ? (doneLeft === 1 ? areaLeft : Math.round(areaLeft / doneLeft)) : null;
    if (status === 'completed') { areaLeft -= area; doneLeft -= 1; }
    const mins = status === 'completed' ? t.durationMin : Math.max(3, Math.round(t.durationMin * (0.2 + rnd() * 0.5)));
    return { ...t, startedAt: at, endedAt: new Date(at.getTime() + mins * MIN), areaM2: area, reason: status === 'stopped' ? pick(STOP_REASONS) : null };
  });
}

/** First sight of a robot at a site: place it, backfill 30 days and plan today. */
export async function seedRobot(r, now = new Date()) {
  const { map, slot } = await placeOn(r.site, r.id);
  const q = 0.92 + rnd() * 0.14;
  const frac = S.dayFraction(now), midnight = now.getTime() - frac * DAY;

  // 29 full days of history, with the odd fault
  for (let d = 1; d < 30; d += 1) {
    const day = S.dayDate(new Date(now.getTime() - d * DAY));
    let faultH = 0;
    if (rnd() < 0.12) {
      const [code, type] = pick(FAULT_TYPES), dur = 8 + Math.floor(rnd() * 70);
      await prisma.robotFault.create({ data: { robotId: r.id, code, type, zoneId: pick(map.zones).id, startedAt: new Date(midnight - d * DAY + (6 + rnd() * 14) * 36e5), durationMin: dur, open: false, resolvedAt: new Date(midnight - d * DAY + 20 * 36e5) } });
      faultH = dur / 60;
    }
    const sched = 5 + Math.floor(rnd() * 3);
    let stop = rnd() < 0.24 - (q - 0.92) * 1.2 ? 1 : 0, miss = rnd() < 0.07 ? 1 : 0;
    if (stop + miss >= sched) { stop = 0; miss = 0; }
    const comp = sched - stop - miss, area = Math.round(comp * (300 + rnd() * 240) * q), run = area / ((700 + rnd() * 240) * q);
    const off = rnd() < 0.1 ? 0.4 + rnd() * 1.6 : rnd() * 0.15, batt = Math.round(run * BATT_PER_H);
    const totals = {
      scheduled: sched, completed: comp, stopped: stop, missed: miss, areaM2: area, runH: run, chargeH: 2.4 + rnd() * 2, faultH, offlineH: off,
      batteryPct: batt, cycles: Math.max(1, Math.round(batt / 75)), lowStops: rnd() < 0.07 ? 1 : 0, waterL: Math.round(area * 0.035), disconnects: off > 0.3 ? 1 + Math.floor(rnd() * 3) : rnd() < 0.2 ? 1 : 0,
    };
    await S.setDay(r.id, day, totals);
    await prisma.cleaningTask.createMany({ data: dayTasks(r, map, midnight - d * DAY, totals) });
  }

  // today so far: earlier tasks, then a plan for the rest of the day
  const today = S.dayDate(now);
  for (const off of [-430, -280, -140]) {
    const at = new Date(now.getTime() + off * MIN);
    if (at.getTime() < midnight) continue;
    const t = newTask(r, map, at);
    const zone = map.zones.find((z) => z.id === t.zoneId);
    const done = rnd() > 0.12, area = done ? Math.round(zone.area * q) : 0, mins = done ? t.durationMin : Math.max(3, Math.round(t.durationMin * 0.4));
    await S.saveTask({ ...t, status: done ? 'completed' : 'stopped', reason: done ? null : 'Stopped by operator', startedAt: at, endedAt: new Date(at.getTime() + mins * MIN), areaM2: area || null });
    await S.addToDay(r.id, today, { scheduled: 1, completed: done ? 1 : 0, stopped: done ? 0 : 1, areaM2: area, runH: mins / 60, waterL: area * 0.035, batteryPct: (mins / 60) * BATT_PER_H });
  }
  await S.addToDay(r.id, today, { chargeH: frac * 24 * 0.12, offlineH: 0.01 });
  for (const off of [20 + rnd() * 40, 150 + rnd() * 60, 300 + rnd() * 90]) {
    const at = new Date(now.getTime() + off * MIN);
    await S.saveTask(newTask(r, map, at));
    await S.addToDay(r.id, S.dayDate(at), { scheduled: 1 });
  }

  const comps = {};
  for (const c of COMPS) {
    const o = { cleaned: rnd() < 0.15 ? 8 + Math.floor(rnd() * 3) : Math.floor(rnd() * 7) };
    if (c.life) { o.used = Math.round(c.life * (rnd() < 0.12 ? 0.9 + rnd() * 0.14 : 0.05 + rnd() * 0.8)); o.installed = Math.round(o.used / 4.6) + Math.floor(rnd() * 6); }
    comps[c.k] = o;
  }
  const maint = r.status === 'MAINTENANCE', d = dockPos(map, slot);
  // about half the fleet is mid-task when first seen, so a new dashboard is not all parked robots
  let status = maint ? 'offline' : rnd() < 0.5 ? 'idle' : 'charging', running = null, progress = 0, pos = d;
  if (!maint && rnd() < 0.5) {
    progress = 0.1 + rnd() * 0.5;
    running = await S.saveTask(newTask(r, map, new Date(now.getTime() - 10 * MIN), { status: 'running', startedAt: new Date(now.getTime() - 10 * MIN) }));
    await S.addToDay(r.id, today, { scheduled: 1 });
    status = 'cleaning'; pos = cleanPos(map.zones.find((z) => z.id === running.zoneId), progress);
  }
  await S.saveState(r.id, {
    siteId: r.siteId, status, battery: 40 + rnd() * 55, mapKey: map.mapKey, zoneId: running?.zoneId || map.zones[0].id, x: pos.x, y: pos.y,
    progress, slot, taskId: running?.id || null, faultId: null, mode: pick(MODES), firmware: `v2.${3 + Math.floor(rnd() * 3)}.${Math.floor(rnd() * 9)}`,
    cleanWater: 60 + rnd() * 40, dirtyWater: rnd() * 30, dust: 10 + rnd() * 70, cycles: 120 + Math.floor(rnd() * 380), lowStops: Math.floor(rnd() * 6),
    components: comps, sim: { q, day: S.dayKey(now), offlineUntil: null, faultUntil: null }, lastSeenAt: maint ? new Date(now.getTime() - DAY) : now,
  });
  await S.logEvent(r.id, `Connected to CleanOps at ${r.site.name}`, now);
}

/** The robot was moved to another site: dock it there and replan. */
async function relocate(r, st, now) {
  const { map, slot } = await placeOn(r.site, r.id);
  await prisma.cleaningTask.updateMany({ where: { robotId: r.id, status: 'running' }, data: { status: 'stopped', reason: 'Robot moved to another site', endedAt: now } });
  await prisma.cleaningTask.deleteMany({ where: { robotId: r.id, status: 'upcoming' } });
  const d = dockPos(map, slot);
  await S.updateState(r.id, { siteId: r.siteId, status: 'idle', mapKey: map.mapKey, zoneId: map.zones[0].id, x: d.x, y: d.y, slot, progress: 0, taskId: null, lastSeenAt: now });
  await S.logEvent(r.id, `Moved to ${r.site.name}`, now);
}

/** Advances one robot by dt seconds. */
async function step(r, st, map, now, dt) {
  const h = dt / 3600, today = S.dayDate(now), inc = {}, events = [];
  const s = { ...st }, sim = { ...(st.sim || {}) }, comps = structuredClone(st.components || {});
  const zoneOf = (id) => map.zones.find((z) => z.id === id) || map.zones[0];
  const toDock = () => { const d = dockPos(map, s.slot); s.x = d.x; s.y = d.y; };
  let task = s.taskId ? await prisma.cleaningTask.findUnique({ where: { id: s.taskId } }) : null;
  const endTask = async (status, reason, extra = {}) => { if (task) await S.saveTask({ status, reason, endedAt: now, ...extra }, task.id); task = null; s.taskId = null; s.progress = 0; };

  if (r.status === 'MAINTENANCE' && s.status !== 'offline') {
    await endTask('stopped', 'Taken out of service');
    s.status = 'offline'; toDock(); events.push('Taken out of service for maintenance');
  }

  switch (s.status) {
    case 'cleaning': {
      const zone = zoneOf(s.zoneId);
      s.progress += dt / ((task?.durationMin || 40) * 60);
      s.battery -= BATT_PER_H * h; s.cleanWater = clamp(s.cleanWater - 0.02 * dt); s.dirtyWater = clamp(s.dirtyWater + 0.018 * dt); s.dust = clamp(s.dust + 0.003 * dt);
      inc.runH = h; inc.batteryPct = BATT_PER_H * h;
      for (const c of COMPS) if (c.life && comps[c.k]) comps[c.k].used = (comps[c.k].used || 0) + h;
      const p = cleanPos(zone, s.progress); s.x = p.x; s.y = p.y;
      if (s.progress >= 1) {
        const area = Math.round(zone.area * (sim.q || 1));
        await endTask('completed', null, { areaM2: area });
        Object.assign(inc, { completed: 1, areaM2: area, waterL: area * 0.035 });
        s.status = 'idle'; events.push(`Task completed in ${zone.name}`);
      } else if (s.battery < 15) {
        await endTask('stopped', 'Low battery');
        Object.assign(inc, { stopped: 1, lowStops: 1 }); s.lowStops += 1;
        s.status = 'charging'; toDock(); events.push('Low battery, returned to dock');
      } else if (rnd() < 0.03 * h) {
        const [code, type] = pick(FAULT_TYPES);
        const f = await S.openFault({ robotId: r.id, code, type, zoneId: zone.id, startedAt: now });
        await endTask('stopped', 'Fault raised during task');
        inc.stopped = 1; s.status = 'fault'; s.faultId = f.id; sim.faultUntil = now.getTime() + (10 + rnd() * 30) * MIN;
        events.push(`Fault ${code}: ${type}`);
      }
      break;
    }
    case 'transit': {
      const t = cleanPos(zoneOf(s.zoneId), 0), dx = t.x - s.x, dy = t.y - s.y, dist = Math.hypot(dx, dy), v = 1.2 * dt;
      inc.runH = h; inc.batteryPct = (BATT_PER_H / 2) * h; s.battery -= (BATT_PER_H / 2) * h;
      if (dist <= v) { s.x = t.x; s.y = t.y; s.status = 'cleaning'; s.progress = 0; events.push(`Cleaning started in ${zoneOf(s.zoneId).name}`); }
      else { s.x += (dx / dist) * v; s.y += (dy / dist) * v; }
      break;
    }
    case 'charging':
      inc.chargeH = h; s.battery += 0.03 * dt; // about 55 minutes from empty to full
      if (s.battery >= 100) { s.battery = 100; s.status = 'idle'; s.cycles += 1; inc.cycles = 1; events.push('Fully charged, on standby'); }
      break;
    case 'fault':
      inc.faultH = h;
      if (now.getTime() >= (sim.faultUntil || 0)) {
        if (s.faultId) await S.closeFault(s.faultId, now);
        s.faultId = null; sim.faultUntil = null; s.status = 'idle'; toDock(); events.push('Fault cleared, back on standby');
      }
      break;
    case 'offline':
      inc.offlineH = h;
      if (r.status !== 'MAINTENANCE' && now.getTime() >= (sim.offlineUntil || 0)) { s.status = 'idle'; sim.offlineUntil = null; events.push('Back online'); }
      break;
    default: { // idle
      if (s.battery < 30) { s.status = 'charging'; toDock(); events.push('Docked for charging'); break; }
      if (rnd() < 0.015 * h) { s.status = 'offline'; sim.offlineUntil = now.getTime() + (20 + rnd() * 40) * MIN; inc.disconnects = 1; events.push('Connection lost'); break; }
      const next = await prisma.cleaningTask.findFirst({ where: { robotId: r.id, status: 'upcoming', scheduledAt: { lte: now } }, orderBy: { scheduledAt: 'asc' } });
      if (next) {
        task = await S.saveTask({ status: 'running', startedAt: now }, next.id);
        s.taskId = task.id; s.zoneId = task.zoneId; s.mode = task.mode; s.progress = 0; s.status = 'transit';
        events.push(`Task started, heading to ${zoneOf(task.zoneId).name}`);
      }
    }
  }
  if (s.status === 'charging') { s.cleanWater = 100; s.dirtyWater = 0; }
  s.battery = clamp(s.battery, 1);

  // tasks the robot could not run while offline or in fault
  if (s.status === 'offline' || s.status === 'fault') {
    const late = await prisma.cleaningTask.updateMany({ where: { robotId: r.id, status: 'upcoming', scheduledAt: { lt: new Date(now.getTime() - 60 * MIN) } }, data: { status: 'missed', reason: s.status === 'offline' ? 'Robot offline' : 'Robot in fault' } });
    if (late.count) inc.missed = late.count;
  }
  // keep one task planned ahead
  if (!(await prisma.cleaningTask.count({ where: { robotId: r.id, status: 'upcoming' } }))) {
    const at = new Date(now.getTime() + (20 + rnd() * 70) * MIN);
    await S.saveTask(newTask(r, map, at));
    await S.addToDay(r.id, S.dayDate(at), { scheduled: 1 });
  }

  // a new day: every part is one more day since its last clean and since it was fitted
  S.rollDays(comps, sim.day, S.dayKey(now));
  sim.day = S.dayKey(now);
  await S.keepUpkeep(r.id, st, s, comps);
  await S.updateState(r.id, { ...pickState(s), components: comps, sim, lastSeenAt: s.status === 'offline' ? st.lastSeenAt : now });
  await S.addToDay(r.id, today, inc);
  for (const m of events) await S.logEvent(r.id, m, now);
}

const STATE_KEYS = ['siteId', 'status', 'battery', 'mapKey', 'zoneId', 'x', 'y', 'progress', 'slot', 'taskId', 'faultId', 'mode', 'firmware', 'cleanWater', 'dirtyWater', 'dust', 'cycles', 'lowStops'];
const pickState = (s) => Object.fromEntries(STATE_KEYS.map((k) => [k, s[k]]));

/**
 * Robots first simulated before past days got task rows have daily totals but no tasks for those days.
 * Fills in tasks that match the totals for every day before the robot's earliest stored task (never today).
 */
export async function backfillTaskHistory(robots, maps, now = new Date()) {
  const todayKey = S.dayKey(now), offset = S.dayDate(now).getTime() - (now.getTime() - S.dayFraction(now) * DAY);
  let added = 0;
  for (const r of robots) {
    const map = r.state && maps[r.state.mapKey];
    if (!map) continue;
    const first = await prisma.cleaningTask.findFirst({ where: { robotId: r.id }, orderBy: { scheduledAt: 'asc' }, select: { scheduledAt: true } });
    const before = first ? S.dayDate(first.scheduledAt) : S.dayDate(now);
    const days = await prisma.robotDailyStat.findMany({ where: { robotId: r.id, day: { lt: before }, scheduled: { gt: 0 } } });
    const rows = days.filter((d) => d.day.toISOString().slice(0, 10) !== todayKey).flatMap((d) => dayTasks(r, map, d.day.getTime() - offset, d));
    if (rows.length) { await prisma.cleaningTask.createMany({ data: rows }); added += rows.length; }
  }
  return added;
}

let historyChecked = false;

/** One simulator step for every robot working at an active site. */
export async function tick(dt, now = new Date(), where = {}) {
  const robots = await prisma.robot.findMany({
    where: { siteId: { not: null }, status: { not: 'RETIRED' }, site: { status: 'ACTIVE' }, tenantId: { not: null }, ...where },
    include: { site: true, state: true },
  });
  const maps = Object.fromEntries((await prisma.siteMap.findMany()).map((m) => [m.mapKey, m]));
  if (!historyChecked) {
    historyChecked = true;
    const n = await backfillTaskHistory(robots, maps, now);
    if (n) console.log(`[telemetry] added ${n} past tasks to match stored daily totals`);
  }
  for (const r of robots) {
    try {
      if (!r.state) await seedRobot(r, now);
      else if (r.state.siteId !== r.siteId || !maps[r.state.mapKey]) await relocate(r, r.state, now);
      else await step(r, r.state, maps[r.state.mapKey], now, dt);
    } catch (e) { console.warn(`[telemetry] robot ${r.serialNo}:`, e.message?.split("\n").filter(Boolean).slice(-3).join(" ")); }
  }
  return robots.length;
}
