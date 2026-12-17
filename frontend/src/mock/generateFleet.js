// Sample fleet generator, ported from the "Robot Fleet Command" prototype (v5).
// It produces the same JSON shape the Express API will return from
// GET /api/fleet (see docs/api-contract.md), so the UI cannot tell the two apart.
// Every number here is made up. Replace with Keenon API data via the backend.

import { COMPS, MODES } from '../domain/constants.js';
import { DAY, hm, pad } from '../domain/format.js';
import { cleanPos, dockPos } from '../domain/geometry.js';

const rng = (seed) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

const TPL = {
  office: [['Reception Lobby', 2, 2, 18, 12], ['Lift Lobby', 22, 2, 10, 12], ['Cafeteria', 34, 2, 24, 12], ['Main Corridor', 2, 16, 56, 5], ['Open Office West', 2, 23, 22, 11], ['Meeting Suite', 26, 23, 12, 11], ['Open Office East', 40, 23, 18, 11]],
  care: [['Reception', 2, 2, 16, 13], ['Waiting Hall', 20, 2, 20, 13], ['Pharmacy', 42, 2, 16, 13], ['Central Corridor', 2, 17, 56, 5], ['Ward Corridor A', 2, 24, 27, 10], ['Ward Corridor B', 31, 24, 27, 10]],
  atrium: [['Atrium', 2, 2, 26, 15], ['Food Court', 30, 2, 28, 15], ['Service Corridor', 2, 19, 56, 4], ['Retail Arcade', 2, 25, 36, 9], ['Back of House', 40, 25, 18, 9]],
};
const SITE_DEFS = [
  { id: 'GGN', name: 'Gurugram Cyber Park', buildings: [{ name: 'Tower A', floors: [['G', 'office'], ['1', 'office'], ['2', 'atrium']] }, { name: 'Tower B', floors: [['G', 'atrium'], ['1', 'office']] }], robots: ['cleaning', 'cleaning', 'transit', 'charging', 'idle', 'fault'] },
  { id: 'NOI', name: 'Noida Tech Campus', buildings: [{ name: 'Block 1', floors: [['G', 'atrium'], ['1', 'office'], ['2', 'office']] }], robots: ['cleaning', 'charging', 'idle', 'offline'] },
  { id: 'BLR', name: 'Bengaluru ORR Campus', buildings: [{ name: 'North Wing', floors: [['G', 'office'], ['1', 'office']] }, { name: 'South Wing', floors: [['G', 'atrium'], ['1', 'office']] }], robots: ['cleaning', 'cleaning', 'idle', 'charging', 'cleaning'] },
  { id: 'MUM', name: 'Mumbai BKC Medical Centre', buildings: [{ name: 'Main Block', floors: [['G', 'care'], ['1', 'care'], ['2', 'care'], ['3', 'office']] }], robots: ['cleaning', 'transit', 'charging', 'idle', 'cleaning'] },
];
export const FAULT_TYPES = [['E-1021', 'Robot stuck / wheel slip'], ['E-1107', 'LiDAR obstructed'], ['E-2003', 'Dirty-water tank full'], ['E-2001', 'Clean-water tank empty'], ['E-3010', 'Roller brush jammed'], ['E-0001', 'Emergency stop pressed'], ['E-1204', 'Localisation lost'], ['E-4002', 'Charging dock not found']];

const STATUS_MIX = ['cleaning', 'cleaning', 'idle', 'charging', 'cleaning', 'transit', 'idle', 'charging', 'cleaning', 'fault', 'idle', 'cleaning'];
const TEMPLATES = ['office', 'atrium', 'office', 'care'];

/**
 * Turns the tenant's real sites and robots (GET /api/tenant/fleet) into a plan for the generator:
 * real names, serials and contracts, with simulated status and telemetry on top.
 * Floor maps come from Keenon later; until then each site gets placeholder floors (at most one per two robots, max 6).
 */
export function planFromTenant(t) {
  return {
    real: true,
    sites: t.sites.map((s) => {
      const rs = t.robots.filter((r) => r.siteId === s.id);
      const n = Math.max(1, Math.min(s.floors || 1, Math.ceil(rs.length / 2), 6));
      return {
        id: `S${s.id}`, dbId: s.id, name: s.name, short: s.code || s.name, city: s.city || null,
        buildings: [{ name: 'Main building', floors: Array.from({ length: n }, (_, k) => [k === 0 ? 'G' : String(k), TEMPLATES[(s.id + k) % TEMPLATES.length]]) }],
        robots: rs.map((r) => ({
          id: r.serialNo, dbId: r.id, name: r.name || r.serialNo, model: r.model,
          status: r.status === 'MAINTENANCE' ? 'offline' : STATUS_MIX[hash(r.serialNo) % STATUS_MIX.length],
          maintenance: r.status === 'MAINTENANCE', contract: r.contract,
        })),
      };
    }),
  };
}

const DEMO_PLAN = { real: false, sites: SITE_DEFS.map((s) => ({ ...s, robots: s.robots.map((status) => ({ status })) })) };

/** Builds a fleet snapshot as plain JSON (dates as ISO strings): the demo fleet, or the tenant's own robots from planFromTenant(). */
export function generateFleet(NOW = new Date(), plan = DEMO_PLAN) {
  const SITE_DEFS = plan.sites;
  const FRAC = Math.max(0.3, (NOW.getHours() * 60 + NOW.getMinutes()) / 1440);
  const mins = (m) => new Date(NOW.getTime() + m * 60000);

  const sites = [], floors = [], robots = [], tasks = [], faults = [], history = {}, events = [];
  const siteFloors = {};
  SITE_DEFS.forEach((s) => {
    sites.push({ id: s.id, dbId: s.dbId ?? null, name: s.name, buildings: s.buildings.map((b) => ({ name: b.name })) });
    siteFloors[s.id] = [];
    s.buildings.forEach((b, bi) => b.floors.forEach(([fl, tp]) => {
      const mapId = `MAP-${s.id}-${bi + 1}${fl}`;
      const zones = TPL[tp].map((z, i) => ({ id: `${mapId}-A${i + 1}`, name: z[0], x: z[1], y: z[2], w: z[3], h: z[4], area: z[3] * z[4] }));
      const cor = zones.find((z) => /Corridor/.test(z.name));
      const f = { key: mapId, mapId, site: s.id, siteShort: s.short ?? s.id, buildingIndex: bi, building: b.name, floor: fl, label: fl === 'G' ? 'Ground floor' : 'Floor ' + fl, dock: { x: 55, y: cor.y + cor.h / 2 }, zones, _slots: 0 };
      floors.push(f); siteFloors[s.id].push(f);
    }));
  });

  let tn = 0;
  SITE_DEFS.forEach((s, si) => s.robots.forEach((spec, i) => {
    const st = spec.status;
    const r = rng(hash(spec.id ?? s.id + i)), sf = siteFloors[s.id], f = sf[i % sf.length], nz = f.zones.length, z = f.zones[(i * 2 + si) % nz];
    const o = {
      id: spec.id ?? `KC40S24${si + 1}${10021 + i * 113}`, dbId: spec.dbId ?? null, name: spec.name ?? `C40-${s.id}-${pad(i + 1)}`, model: spec.model ?? 'KLEENBOT C40',
      maintenance: !!spec.maintenance, contract: spec.contract ?? null, site: s.id, floorKey: f.key, zoneId: z.id, status: st, progress: 0, slot: f._slots++,
      cycles: 120 + Math.floor(r() * 380), lowStops: Math.floor(r() * 6), cleanW: Math.round(20 + r() * 75), dirtyW: Math.round(10 + r() * 70),
      fw: `v2.${3 + Math.floor(r() * 3)}.${Math.floor(r() * 9)}`, idleT: 0, idleWait: st === 'idle' ? 150 + Math.floor(r() * 200) : 10 + Math.floor(r() * 12),
      q: 0.92 + r() * 0.14, mode: MODES[(i + si) % 4], lastSeen: NOW, doneToday: 0, taskId: null, faultId: null,
    };
    // brush/filter/squeegee draws kept so the random sequence matches the prototype
    r(); r(); r();
    const d = dockPos(f, o.slot);
    let p = d;
    if (st === 'cleaning') { o.progress = 0.15 + r() * 0.5; o.battery = 38 + r() * 45; p = cleanPos(z, o.progress); }
    else if (st === 'transit') { o.battery = 62 + r() * 30; }
    else if (st === 'charging') { o.battery = 22 + r() * 50; }
    else if (st === 'idle') { o.battery = 64 + r() * 34; }
    else if (st === 'fault') { o.battery = 47; p = cleanPos(z, 0.42); }
    else { o.battery = 9; p = cleanPos(z, 0.7); o.lastSeen = mins(-184); }
    o.x = p.x; o.y = p.y;
    robots.push(o);
    const mk = (off, status, zz, extra = {}) => {
      const t = { id: `WO-${s.id}-${1200 + tn++}`, rid: o.id, zoneId: zz.id, mode: MODES[Math.floor(r() * 4)], sched: mins(off), dur: 25 + Math.floor(r() * 35), status, reason: null, ...extra };
      tasks.push(t); return t;
    };
    [-430, -280, -140].forEach((off, k) => {
      let stt = r() < 0.12 ? 'stopped' : 'completed';
      if (st === 'offline' && k === 2) stt = 'missed';
      if (stt === 'completed') o.doneToday++;
      mk(off, stt, f.zones[(i + k) % nz], stt === 'stopped' ? { reason: 'Stopped by operator' } : stt === 'missed' ? { reason: 'Robot offline' } : {});
    });
    if (st === 'cleaning' || st === 'transit') o.taskId = mk(st === 'cleaning' ? -Math.round(o.progress * 40) : -2, 'running', z, { mode: o.mode, dur: 40 }).id;
    if (st === 'fault') mk(-52, 'stopped', z, { reason: 'Fault raised during task' });
    [95, 250, 430].forEach((off, k) => mk(off + Math.floor(r() * 30), 'upcoming', f.zones[(i + k + 3) % nz]));
  }));

  const floorBy = Object.fromEntries(floors.map((f) => [f.key, f]));
  robots.forEach((rb) => {
    const r = rng(hash(rb.id + 'h')), fz = floorBy[rb.floorKey].zones, nz = fz.length;
    history[rb.id] = [];
    for (let d = 0; d < 30; d++) {
      const k = d === 0 ? FRAC : 1, isF = d === 0 && rb.status === 'fault';
      let fh = 0;
      if (r() < 0.12 || isF) {
        const ft = FAULT_TYPES[Math.floor(r() * FAULT_TYPES.length)], dur = isF ? 35 : 8 + Math.floor(r() * 70);
        const ev = { id: 'F-' + (1000 + faults.length), rid: rb.id, day: d, code: ft[0], type: ft[1], dur, zoneId: isF ? rb.zoneId : fz[Math.floor(r() * nz)].id, time: isF ? hm(mins(-35)) : pad(6 + Math.floor(r() * 14)) + ':' + pad(Math.floor(r() * 60)), open: isF };
        faults.push(ev);
        if (isF) rb.faultId = ev.id;
        fh = dur / 60;
      }
      const sched = Math.max(2, Math.round((5 + Math.floor(r() * 3)) * k));
      let stop = r() < 0.24 - (rb.q - 0.92) * 1.2 ? 1 : 0, miss = r() < 0.07 ? 1 : 0;
      if (stop + miss >= sched) { stop = 0; miss = 0; }
      const comp = sched - stop - miss, area = Math.round(comp * (300 + r() * 240) * rb.q), run = area / ((700 + r() * 240) * rb.q);
      let off = (r() < 0.1 ? 0.4 + r() * 1.6 : r() * 0.15) * k;
      if (rb.status === 'offline' && d === 0) off = 3.1;
      const charge = (2.4 + r() * 2) * k, hrs = 24 * k, batt = Math.round((run / 6) * 100);
      history[rb.id].push({ sched, comp, stop, miss, area, run, charge, idle: Math.max(0, hrs - run - charge - fh - off), fault: fh, off, hrs, batt, cycles: Math.max(d === 0 ? 0 : 1, Math.round(batt / 75)), lowStops: r() < 0.07 ? 1 : 0, water: Math.round(area * 0.035), disc: off > 0.3 ? 1 + Math.floor(r() * 3) : r() < 0.2 ? 1 : 0 });
    }
  });

  const zoneName = (id) => floors.flatMap((f) => f.zones).find((z) => z.id === id).name;
  robots.filter((r) => r.status !== 'offline').slice(0, 7).forEach((r, i) =>
    events.push({ t: mins(-3 - i * 7), rid: r.id, msg: ['Task started in ' + zoneName(r.zoneId), 'Docked for charging', 'Task completed', 'Returned to standby', 'Map ' + r.floorKey + ' synced'][i % 5] }));
  const fr = robots.find((r) => r.faultId);
  if (fr) { const ft = faults.find((f) => f.id === fr.faultId); events.unshift({ t: mins(-35), rid: fr.id, msg: `Fault ${ft.code}: ${ft.type}` }); }
  events.sort((a, b) => b.t - a.t);

  // Maintenance: component counters and AMC/CMC contracts
  robots.forEach((rb, i) => {
    let r = rng(hash(rb.id + 'c'));
    rb.dust = Math.round(10 + r() * 80);
    rb.comp = {};
    COMPS.forEach((c) => {
      const o = { cleaned: r() < 0.15 ? 8 + Math.floor(r() * 3) : Math.floor(r() * 7) };
      if (c.life) { o.used = Math.round(c.life * (r() < 0.12 ? 0.9 + r() * 0.14 : 0.05 + r() * 0.8)); o.installed = Math.round(o.used / 4.6) + Math.floor(r() * 6); }
      rb.comp[c.k] = o;
    });
    r = rng(hash(rb.id + 'k'));
    if (plan.real) { rb.amc = realContract(rb.contract, NOW); delete rb.contract; return; }
    delete rb.contract;
    const type = i === 9 ? null : ['CMC', 'AMC', 'AMC', 'CMC'][i % 4];
    if (!type) { rb.amc = null; return; }
    const so = i === 14 ? -402 : i === 4 ? -330 : i === 11 ? -352 : -(15 + Math.floor(r() * 280));
    const start = new Date(NOW.getTime() + so * DAY), done = Math.min(4, Math.floor(-so / 91));
    rb.amc = {
      type, no: `${type}-${rb.site}-${String(start.getFullYear()).slice(2)}-${101 + i}`, start, end: new Date(start.getTime() + 365 * DAY), provider: 'Authorised Keenon service partner', done, visits: 4,
      next: done < 4 ? new Date(start.getTime() + (done + 1) * 91 * DAY) : null,
      scope: type === 'AMC' ? 'Preventive maintenance visits and labour. Spare parts are billed separately.' : 'Preventive maintenance, breakdown labour and spare parts. Consumables are excluded.',
    };
  });

  floors.forEach((f) => delete f._slots);
  robots.forEach((rb) => { if (rb.maintenance) rb.lastSeen = mins(-60 * 24); });
  // Round-trip through JSON so the mock gives exactly what an HTTP response would.
  return JSON.parse(JSON.stringify({ generatedAt: NOW, sample: true, real: !!plan.real, sites, floors, robots, tasks, faults, history, events, faultTypes: FAULT_TYPES }));
}

/** A real AMC/CMC contract in the shape the maintenance screens use. Next PM visit assumes visits are spread evenly over the term. */
function realContract(c, NOW) {
  if (!c) return null;
  const start = new Date(`${c.startDate}T00:00:00`), end = new Date(`${c.endDate}T23:59:59`);
  const visits = Math.max(1, c.pmVisits || 4), gap = (end - start) / visits;
  const next = c.pmVisitsDone < visits ? new Date(start.getTime() + (c.pmVisitsDone + 1) * gap) : null;
  return { type: c.type, no: c.contractNo, start, end, provider: c.provider || '—', done: c.pmVisitsDone, visits, next, scope: c.scope || '' };
}
