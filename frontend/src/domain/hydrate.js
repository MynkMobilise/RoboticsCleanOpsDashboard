// Turns the flat JSON snapshot from the API (or the mock) into a linked
// in-memory model: robot.floor, robot.zone, task.zone, zone.floor and so on,
// plus lookup tables. Views only ever read this model.

const date = (v) => (v == null ? null : new Date(v));

export function hydrate(dto) {
  const NOW = new Date(dto.generatedAt);
  const m = {
    NOW,
    FRAC: Math.max(0.3, (NOW.getHours() * 60 + NOW.getMinutes()) / 1440),
    sample: !!dto.sample, real: !!dto.real, counts: dto.counts || null, fleetKey: dto.fleetKey || null, telemetry: dto.telemetry || null, simulated: !!dto.sample || dto.telemetry !== 'keenon',
    SITES: [], FLOORS: [], ROBOTS: [], TASKS: [], FAULTS: [], LOG: [], H: dto.history,
    FTYPES: dto.faultTypes,
    SB: {}, FB: {}, ZB: {}, RB: {},
  };
  dto.sites.forEach((s) => { const site = { ...s, floors: [] }; m.SITES.push(site); m.SB[s.id] = site; });
  dto.floors.forEach((f) => {
    const floor = { ...f, bi: f.buildingIndex };
    floor.zones = f.zones.map((z) => { const zone = { ...z, floor }; m.ZB[z.id] = zone; return zone; });
    m.FLOORS.push(floor); m.FB[f.key] = floor; m.SB[f.site].floors.push(floor);
  });
  dto.tasks.forEach((t) => m.TASKS.push({ ...t, zone: m.ZB[t.zoneId], sched: date(t.sched) }));
  dto.faults.forEach((f) => m.FAULTS.push({ ...f, zone: m.ZB[f.zoneId] }));
  const TB = Object.fromEntries(m.TASKS.map((t) => [t.id, t]));
  dto.robots.forEach((r) => {
    const robot = {
      idleT: 0, idleWait: 15, ...r,
      floor: m.FB[r.floorKey], zone: m.ZB[r.zoneId], lastSeen: date(r.lastSeen),
      task: r.taskId ? TB[r.taskId] : null, fault: r.faultId ? m.FAULTS.find((f) => f.id === r.faultId) : null,
      amc: r.amc ? { ...r.amc, start: date(r.amc.start), end: date(r.amc.end), next: date(r.amc.next) } : null,
    };
    m.ROBOTS.push(robot); m.RB[r.id] = robot;
  });
  dto.events.forEach((e) => m.LOG.push({ ...e, t: date(e.t) }));
  return m;
}

/**
 * Applies a live update from GET /api/tenant/fleet/live onto the model.
 * Shape: { robots: [{ id, status, battery, x, y, progress, zoneId, taskId, faultId, cleanW, dirtyW, dust, lastSeen, ... }],
 *          tasks: [{ id, rid, zoneId, mode, sched, dur, status, reason }], faults: [...], events: [{ t, rid, msg }] }
 * New tasks and faults are added; robots only update (a new robot changes fleetKey and reloads the snapshot).
 */
export function applyLive(m, patch) {
  (patch.tasks || []).forEach((p) => {
    const t = m.TASKS.find((x) => x.id === p.id);
    if (t) Object.assign(t, p, { sched: date(p.sched) });
    else if (m.ZB[p.zoneId] && m.RB[p.rid]) m.TASKS.push({ ...p, zone: m.ZB[p.zoneId], sched: date(p.sched) });
  });
  (patch.faults || []).forEach((p) => {
    const f = m.FAULTS.find((x) => x.id === p.id);
    const zone = m.ZB[p.zoneId] || m.RB[p.rid]?.floor.zones[0];
    if (f) Object.assign(f, p, { zone, zoneId: zone?.id });
    else if (zone) m.FAULTS.push({ ...p, zone, zoneId: zone.id });
  });
  (patch.robots || []).forEach((p) => {
    const r = m.RB[p.id];
    if (!r) return;
    const { floorKey, ...rest } = p; // eslint-disable-line no-unused-vars
    Object.assign(r, rest);
    if (p.zoneId && m.ZB[p.zoneId]) r.zone = m.ZB[p.zoneId];
    if ('taskId' in p) r.task = p.taskId ? m.TASKS.find((t) => t.id === p.taskId) || null : null;
    if ('faultId' in p) r.fault = p.faultId ? m.FAULTS.find((f) => f.id === p.faultId) || null : null;
    if (p.lastSeen) r.lastSeen = date(p.lastSeen);
  });
  const seen = new Set(m.LOG.map((e) => `${+e.t}|${e.rid}|${e.msg}`));
  (patch.events || []).slice().reverse().forEach((e) => {
    const k = `${+date(e.t)}|${e.rid}|${e.msg}`;
    if (!seen.has(k)) m.LOG.unshift({ ...e, t: date(e.t) });
  });
  m.LOG.length = Math.min(m.LOG.length, 60);
}
