// Browser-side live simulation used in mock mode. It stands in for Keenon
// status polling / webhooks and mutates the hydrated model every 2 seconds.

import { cleanPos, dockPos } from '../domain/geometry.js';

export function simulateTick(m) {
  const log = (r, msg) => { m.LOG.unshift({ t: new Date(), rid: r.id, msg }); if (m.LOG.length > 60) m.LOG.pop(); };
  m.ROBOTS.forEach((r) => {
    if (r.status === 'cleaning') {
      r.progress += 0.0045; r.cleanW = Math.max(0, r.cleanW - 0.07); r.dirtyW = Math.min(100, r.dirtyW + 0.06); r.dust = Math.min(100, r.dust + 0.01); r.battery = Math.max(5, r.battery - 0.05);
      const p = cleanPos(r.zone, r.progress); r.x = p.x; r.y = p.y;
      if (r.progress >= 1) {
        r.task.status = 'completed'; r.task = null; r.progress = 0; r.status = 'idle'; r.idleT = 0; r.idleWait = 10 + Math.floor(Math.random() * 10); r.doneToday++;
        log(r, 'Task completed in ' + r.zone.name);
      } else if (r.battery < 15) {
        r.task.status = 'stopped'; r.task.reason = 'Low battery'; r.task = null; r.progress = 0; r.status = 'charging'; r.lowStops++;
        const d = dockPos(r.floor, r.slot); r.x = d.x; r.y = d.y;
        log(r, 'Low battery, returned to dock');
      }
    } else if (r.status === 'transit') {
      const t = cleanPos(r.zone, 0), dx = t.x - r.x, dy = t.y - r.y, dist = Math.hypot(dx, dy);
      if (dist < 3) { r.x = t.x; r.y = t.y; r.status = 'cleaning'; r.progress = 0; log(r, 'Cleaning started in ' + r.zone.name); }
      else { r.x += (dx / dist) * 3; r.y += (dy / dist) * 3; }
    } else if (r.status === 'charging') {
      r.battery = Math.min(100, r.battery + 0.2);
      if (r.battery >= 100) { r.status = 'idle'; r.idleT = 0; r.idleWait = 20; log(r, 'Fully charged, on standby'); }
    } else if (r.status === 'idle') {
      if (++r.idleT > r.idleWait && r.battery > 30) {
        const t = m.TASKS.filter((x) => x.rid === r.id && x.status === 'upcoming').sort((a, b) => a.sched - b.sched)[0];
        if (t) { t.status = 'running'; t.sched = new Date(); r.task = t; r.zone = t.zone; r.mode = t.mode; r.status = 'transit'; log(r, 'Task ' + t.id + ' started, heading to ' + t.zone.name); }
        else r.idleT = -9999;
      }
    }
  });
}
