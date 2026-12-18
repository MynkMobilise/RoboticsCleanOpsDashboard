import { C, STC, STL } from '../domain/constants.js';
import { fmt } from '../domain/format.js';
import { worst } from '../domain/metrics.js';
import { useDash } from '../state/DashboardContext.jsx';
import { ChartBox, soft } from '../components/ChartBox.jsx';
import { FloorMap } from '../components/FloorMap.jsx';
import { CompRow, ExpiryRows, FreshWaterRows } from '../components/maintenance.jsx';
import { Bat, Card, CountUp, Icon, Ring, Rows, Stat, Stats, StatusLegend, Tabs, TaskRow } from '../components/ui.jsx';

/** KPI tile definitions: [title, description, robot filter for the drill-down, colour, icon]. */
export const KDEF = {
  total: ['Total robots deployed', 'Every C40 registered to the selected site.', () => true, C.navy, 'robot'],
  active: ['Active robots', 'Online and operational (cleaning, heading to a zone, idle or charging).', (r) => !['offline', 'fault'].includes(r.status), C.ok, 'power'],
  inactive: ['Inactive robots', 'Offline or not operational because of a fault.', (r) => ['offline', 'fault'].includes(r.status), C.bad, 'off'],
  ontask: ['Robots on active tasks', 'Assigned to a cleaning task right now, including robots still travelling to their zone.', (r) => ['cleaning', 'transit'].includes(r.status), C.blue, 'target'],
  idle: ['Idle robots', 'Online with no task assigned.', (r) => r.status === 'idle', C.ok, 'pause'],
  battery: ['Battery status', 'Current battery level of each robot, lowest first.', () => true, C.warn, 'battery'],
  charging: ['Robots charging', 'Connected to a charging dock.', (r) => r.status === 'charging', C.warn, 'bolt'],
  cleaning: ['Robots cleaning', 'Actively performing a cleaning operation.', (r) => r.status === 'cleaning', C.cyan, 'sparkle'],
  upcoming: ['Upcoming tasks', 'Next scheduled tasks for the selected robots.', null, C.blue, 'clock'],
  location: ['Robot location', 'Where each robot is, grouped by building and floor.', () => true, C.navy, 'pin'],
};

function Hero() {
  const { model, S, q } = useDash();
  const rs = q.scope(), d0 = q.D(0, rs), v = q.kvals();
  const sc = rs.map(q.robotScore), hs = sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : 0;
  const area = q.scopeFloors().reduce((s, f) => s + f.zones.reduce((t, z) => t + z.area, 0), 0);
  const chip = (i, val, l) => <div className="hchip"><Icon n={i} /><div><b><CountUp value={val} /></b><span>{l}</span></div></div>;
  return (
    <section className="hero">
      <div className="hbot"><span className="rshow"><img src="/img/c40-angle.jpg" alt="Keenon C40 robot, three-quarter view" /></span></div>
      <div className="htxt">
        <span className="eyebrow"><i />Robotic operations centre · {model.simulated ? 'simulated telemetry' : 'live telemetry'}</span>
        <h2>{S.robot !== 'ALL' ? model.RB[S.robot].name : S.site === 'ALL' ? 'All sites, one fleet' : model.SB[S.site].name}</h2>
        <p>{rs.length} KLEENBOT C40 unit{rs.length === 1 ? '' : 's'} covering {fmt(area)} m² of mapped floor</p>
        <div className="hchips">
          {chip('power', v.active[0], 'robots operational')}
          {chip('sparkle', v.cleaning[0], 'cleaning right now')}
          {chip('area', fmt(d0.area) + ' m²', 'cleaned today')}
          {chip('check', d0.comp, 'tasks completed today')}
        </div>
      </div>
      <div className="hgauge">
        <Ring v={hs} label="Fleet health" color={hs < 75 ? '#FFB547' : '#19D3F3'} />
        <small>Completion, utilization, uptime and reliability, {q.rangeL().toLowerCase()}</small>
      </div>
    </section>
  );
}

function Kpis() {
  const { q, openDrawer } = useDash();
  const v = q.kvals();
  return (
    <div className="kpis">
      {Object.entries(KDEF).map(([k, d]) => (
        <button key={k} className="kpi" style={{ '--k': d[3] }} onClick={() => openDrawer('kpi', k)}>
          <span className="ki"><Icon n={d[4]} /></span>
          <span className="kl">{d[0]}</span>
          <b><CountUp value={v[k][0]} /></b>
          <span className="ks">{v[k][1]}</span>
          <span className="kbar"><i style={{ width: v[k][2] + '%' }} /></span>
          <span className="go">DETAILS ›</span>
        </button>
      ))}
    </div>
  );
}

export function Overview() {
  const { model, S, set, q, go, openDrawer } = useDash();
  const { RB, LOG, FB, SB } = model;
  const rs = q.scope(), a = q.A(rs), c = q.ctx();
  const busy = (f) => rs.filter((r) => r.floor === f && r.status === 'cleaning').length;
  const floors = [...new Set(rs.map((r) => r.floor))].sort((x, y) => busy(y) - busy(x)).slice(0, 5);
  const f = floors.includes(FB[S.ovFloor]) ? FB[S.ovFloor] : floors[0];
  const ids = new Set(rs.map((r) => r.id));
  const attention = q.allComps(rs).filter((x) => x.i.st !== 'good').sort(worst).slice(0, 16);

  return (
    <>
      <Hero />
      <Kpis />
      <div className="grid g21">
        <Card title="Live floor map" sub={f ? `${SB[f.site].name} · ${f.building} · ${f.label} · click a robot or a zone` : ''}
          extra={<button className="btn pri" onClick={() => go('live-map')}>Open live tracking</button>}>
          {f ? (
            <>
              <Tabs value={f.key} onChange={(id) => set({ ovFloor: id })}
                items={floors.map((x) => ({ id: x.key, label: `${S.site === 'ALL' ? x.siteShort + ' · ' : ''}${x.building} ${x.floor}`, count: rs.filter((r) => r.floor === x).length }))} />
              <FloorMap f={f} />
              <StatusLegend />
            </>
          ) : <p className="note">No robots in this selection.</p>}
        </Card>
        <Card title="Fleet status" sub="Click a segment to list the robots">
          <ChartBox type="doughnut" labels={Object.keys(STC).map((s) => STL[s])}
            datasets={[{ data: q.statusCounts(rs), backgroundColor: Object.values(STC), borderWidth: 3, borderColor: '#fff', hoverOffset: 10, borderRadius: 6 }]}
            opts={{ click: (i) => openDrawer('status', Object.keys(STC)[i]) }} />
        </Card>
      </div>
      <div className="grid g3">
        <Card title="Battery status" sub="Current level per robot, lowest first">
          <Rows scroll>
            {[...rs].sort((x, y) => x.battery - y.battery).map((r) => (
              <button key={r.id} className="row" onClick={() => openDrawer('robot', r.id)}>
                <span className="rn"><b>{r.name}</b><small>{r.status === 'charging' ? 'Charging' : r.status === 'offline' ? 'Last reported level' : '~' + fmt((r.battery / 100) * 6, 1) + ' h runtime left'}</small></span>
                <Bat b={r.battery} />
              </button>
            ))}
          </Rows>
        </Card>
        <Card title="Upcoming tasks" sub="Next scheduled work orders" extra={<button className="btn" onClick={() => openDrawer('kpi', 'upcoming')}>View all</button>}>
          <Rows scroll empty="Nothing scheduled.">{q.upcoming(rs).slice(0, 12).map((t) => <TaskRow key={t.id} t={t} />)}</Rows>
        </Card>
        <Card title="Live activity" sub="Latest robot events">
          <Rows scroll empty="No events yet.">
            {LOG.filter((l) => ids.has(l.rid)).slice(0, 14).map((l, i) => (
              <button key={l.t.getTime() + l.rid + i} className="row" onClick={() => openDrawer('robot', l.rid)}>
                <time>{String(l.t.getHours()).padStart(2, '0')}:{String(l.t.getMinutes()).padStart(2, '0')}</time>
                <span className="rn"><b>{l.msg}</b><small>{RB[l.rid].name} · {q.locS(RB[l.rid])}</small></span>
              </button>
            ))}
          </Rows>
        </Card>
      </div>
      <div className="grid g3">
        <Card title="Fresh water tanks" sub="16 L tank per robot, lowest first" extra={<button className="btn" onClick={() => go('water')}>View all</button>}>
          <Rows scroll><FreshWaterRows rs={rs} /></Rows>
        </Card>
        <Card title="Parts needing attention" sub="Replacement, refill or emptying due" extra={<button className="btn" onClick={() => go('components')}>View all</button>}>
          <Rows scroll empty="All parts are healthy.">{attention.map((x) => <CompRow key={x.r.id + x.c.k} r={x.r} c={x.c} i={x.i} showC />)}</Rows>
        </Card>
        <Card title="AMC and CMC expiries" sub="Contracts by days left" extra={<button className="btn" onClick={() => go('contracts')}>View all</button>}>
          <Rows scroll><ExpiryRows rs={rs} /></Rows>
        </Card>
      </div>
      <Stats>
        <Stat label="Area cleaned" value={fmt(a.area) + ' m²'} sub={q.rangeL()} onClick={() => go('rep-cleaning')} />
        <Stat label="Task completion" value={fmt(a.compRate, 1) + '%'} sub={`${a.comp} of ${a.sched} tasks`} onClick={() => go('rep-tasks')} />
        <Stat label="Fleet uptime" value={fmt(a.uptime, 1) + '%'} sub="time online" onClick={() => go('rep-uptime')} />
        <Stat label="Labour hours saved" value={fmt(a.area / 250)} sub="vs manual at 250 m²/h" onClick={() => go('rep-cleaning')} />
      </Stats>
      <div className="grid g2">
        <Card title="Scheduled vs completed tasks" sub={q.trendL() + ' · click a day'}>
          <ChartBox type="bar" labels={c.labels} datasets={[{ label: 'Scheduled', data: c.per.map((p) => p.sched), backgroundColor: C.sky }, { label: 'Completed', data: c.per.map((p) => p.comp), backgroundColor: C.navy }]}
            opts={{ click: (i) => openDrawer('day', c.days[i]) }} />
        </Card>
        <Card title="Area cleaned per day" sub={q.trendL() + ' · m²'}>
          <ChartBox type="line" labels={c.labels} datasets={[{ label: 'Area cleaned (m²)', data: c.per.map((p) => p.area), borderColor: C.cyan, backgroundColor: soft(C.cyan) }]}
            opts={{ click: (i) => openDrawer('day', c.days[i]) }} />
        </Card>
      </div>
    </>
  );
}
