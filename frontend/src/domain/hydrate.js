// Turns the flat JSON snapshot from the API (or the mock) into a linked
// in-memory model: robot.floor, robot.zone, task.zone, zone.floor and so on,
// plus lookup tables. Views only ever read this model.

const date = (v) => (v == null ? null : new Date(v));

export function hydrate(dto) {
  const NOW = new Date(dto.generatedAt);
  const m = {
    NOW,
    FRAC: Math.max(0.3, (NOW.getHours() * 60 + NOW.getMinutes()) / 1440),
    sample: !!dto.sample, real: !!dto.real, counts: null,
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
 * Applies a live status update from GET /api/fleet/live (HTTP mode) onto the model.
 * Shape: { robots: [{ id, status, battery, x, y, progress, zoneId, taskId, cleanW, dirtyW, dust, lastSeen }],
 *          tasks: [{ id, status, reason, sched }], events: [{ t, rid, msg }] }
 */
export function applyLive(m, patch) {
  (patch.tasks || []).forEach((p) => {
    const t = m.TASKS.find((x) => x.id === p.id);
    if (t) Object.assign(t, p, p.sched ? { sched: date(p.sched) } : {});
  });
  (patch.robots || []).forEach((p) => {
    const r = m.RB[p.id];
    if (!r) return;
    Object.assign(r, p);
    if (p.zoneId) r.zone = m.ZB[p.zoneId];
    if ('taskId' in p) r.task = p.taskId ? m.TASKS.find((t) => t.id === p.taskId) : null;
    if (p.lastSeen) r.lastSeen = date(p.lastSeen);
  });
  (patch.events || []).forEach((e) => m.LOG.unshift({ ...e, t: date(e.t) }));
  m.LOG.length = Math.min(m.LOG.length, 60);
}
