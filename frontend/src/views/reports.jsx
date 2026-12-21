// The nine operational reports.

import { C } from '../domain/constants.js';
import { useEffect, useState } from 'react';
import { apiMode } from '../api/client.js';
import { tenantApi } from '../tenant/tenantApi.js';
import { pastTasks } from '../domain/taskHistory.js';
import { fmt, fmtD, hm, lastCleaned } from '../domain/format.js';
import { score } from '../domain/metrics.js';
import { useDash } from '../state/DashboardContext.jsx';
import { ChartBox, soft } from '../components/ChartBox.jsx';
import { DataTable, useCsvTable } from '../components/DataTable.jsx';
import { CoverageLegend, FloorMap } from '../components/FloorMap.jsx';
import { Bat, Card, Mono, Pill, Stat, Stats, Tabs } from '../components/ui.jsx';

/** Robot + site columns followed by report-specific ones. Rows are { r, a } from ctx().by */
const useRobotCols = (extra) => {
  const { model } = useDash();
  return [{ h: 'Robot', f: (x) => <b>{x.r.name}</b> }, { h: 'Site', f: (x) => model.SB[x.r.site].name }, ...extra];
};

/** Standard report layout: four stat tiles, two charts, one detail table. */
function Report({ stats, charts, title, sub, cols, rows, onRow }) {
  const t = useCsvTable();
  return (
    <>
      <Stats>{stats}</Stats>
      <div className="grid g2">{charts}</div>
      <Card title={title} sub={sub} extra={t.csv}><DataTable tableRef={t.ref} cols={cols} rows={rows} onRow={onRow} /></Card>
    </>
  );
}

export function Utilization() {
  const { q, S, openDrawer } = useDash();
  const c = q.ctx(), a = c.a, n = c.rs.length || 1;
  const ds = (l, k, col) => ({ label: l, data: c.per.map((p) => +(p[k] / n).toFixed(2)), backgroundColor: col });
  return (
    <Report title="Robot utilization detail" sub={q.rangeL()} rows={c.by} onRow={(x) => () => openDrawer('robot', x.r.id)}
      stats={<>
        <Stat label="Utilization" value={fmt(a.util, 1) + '%'} sub="cleaning hours ÷ 12 planned hours a day" />
        <Stat label="Cleaning hours" value={fmt(a.run, 1)} sub={q.rangeL()} />
        <Stat label="Idle hours" value={fmt(a.idle, 1)} sub="online without a task" />
        <Stat label="Cleaning per robot" value={fmt(a.run / n / S.range, 1) + ' h'} sub="average per day" />
      </>}
      charts={<>
        <Card title="How robot hours are spent" sub="Average hours per robot per day · click a day">
          <ChartBox type="bar" labels={c.labels} datasets={[ds('Cleaning', 'run', C.cyan), ds('Charging', 'charge', C.warn), ds('Idle', 'idle', C.sky), ds('Fault', 'fault', C.bad), ds('Offline', 'off', C.off)]}
            opts={{ stacked: 1, ytitle: 'hours', click: (i) => openDrawer('day', c.days[i]) }} />
        </Card>
        <Card title="Utilization by robot" sub={q.rangeL() + ' · click a robot'}>
          <ChartBox type="bar" labels={c.by.map((x) => x.r.name)} datasets={[{ label: 'Utilization %', data: c.by.map((x) => +x.a.util.toFixed(1)), backgroundColor: C.navy }]}
            opts={{ horiz: 1, click: (i) => openDrawer('robot', c.by[i].r.id) }} />
        </Card>
      </>}
      cols={useRobotCols([
        { h: 'Cleaning h', n: 1, f: (x) => fmt(x.a.run, 1) }, { h: 'Charging h', n: 1, f: (x) => fmt(x.a.charge, 1) }, { h: 'Idle h', n: 1, f: (x) => fmt(x.a.idle, 1) },
        { h: 'Fault h', n: 1, f: (x) => fmt(x.a.fault, 1) }, { h: 'Offline h', n: 1, f: (x) => fmt(x.a.off, 1) }, { h: 'Utilization', n: 1, f: (x) => fmt(x.a.util, 1) + '%' }])} />
  );
}

export function Cleaning() {
  const { q, openDrawer } = useDash();
  const c = q.ctx(), a = c.a;
  return (
    <Report title="Cleaning performance detail" sub={q.rangeL()} rows={c.by} onRow={(x) => () => openDrawer('robot', x.r.id)}
      stats={<>
        <Stat label="Area cleaned" value={fmt(a.area) + ' m²'} sub={q.rangeL()} />
        <Stat label="Productivity" value={fmt(a.prod) + ' m²/h'} sub="C40 rated up to 1,100 m²/h" />
        <Stat label="Water used" value={fmt(a.water) + ' L'} sub="estimated from area" />
        <Stat label="Labour hours saved" value={fmt(a.area / 250)} sub="vs manual at 250 m²/h" />
      </>}
      charts={<>
        <Card title="Area cleaned per day" sub="m² · click a day">
          <ChartBox type="line" labels={c.labels} datasets={[{ label: 'Area cleaned (m²)', data: c.per.map((p) => p.area), borderColor: C.cyan, backgroundColor: soft(C.cyan) }]} opts={{ click: (i) => openDrawer('day', c.days[i]) }} />
        </Card>
        <Card title="Productivity by robot" sub="m² per cleaning hour · click a robot">
          <ChartBox type="bar" labels={c.by.map((x) => x.r.name)} datasets={[{ label: 'm²/h', data: c.by.map((x) => Math.round(x.a.prod)), backgroundColor: C.navy }]} opts={{ horiz: 1, click: (i) => openDrawer('robot', c.by[i].r.id) }} />
        </Card>
      </>}
      cols={useRobotCols([
        { h: 'Area m²', n: 1, f: (x) => fmt(x.a.area) }, { h: 'Cleaning h', n: 1, f: (x) => fmt(x.a.run, 1) }, { h: 'm²/h', n: 1, f: (x) => fmt(x.a.prod) },
        { h: 'Tasks done', n: 1, f: (x) => x.a.comp }, { h: 'Avg m²/task', n: 1, f: (x) => fmt(x.a.comp ? x.a.area / x.a.comp : 0) }, { h: 'Water L', n: 1, f: (x) => fmt(x.a.water) }])} />
  );
}

/**
 * Task rows for the selected period. Today comes from the live model; longer periods are loaded from the server
 * (GET /api/tenant/reports/tasks) when connected to it. In sample mode only today's tasks exist.
 */
function useTaskLog() {
  const { model, S, q } = useDash();
  const [past, setPast] = useState({ key: null, rows: [], truncated: false, error: null });
  const site = S.site === 'ALL' ? '' : model.SB[S.site]?.dbId || '';
  const robot = S.robot === 'ALL' ? '' : S.robot;
  const key = `${S.range}|${site}|${robot}`;
  const remote = apiMode === 'http' && model.real && S.range > 1;
  useEffect(() => {
    if (!remote) return undefined;
    let gone = false;
    setPast((p) => ({ ...p, key: null, error: null }));
    tenantApi.listTasks({ days: S.range, site, robot }).then(
      (d) => {
        if (gone) return;
        const rows = d.tasks.filter((t) => model.RB[t.rid]).map((t) => {
          const live = model.TASKS.find((x) => x.id === t.id);
          if (live) return live;
          const row = { ...t, zone: model.ZB[t.zoneId] || null, sched: new Date(t.sched) };
          pastTasks.set(t.id, row);
          return row;
        });
        setPast({ key, rows, truncated: d.truncated, error: null });
      },
      (e) => { if (!gone) setPast({ key, rows: [], truncated: false, error: e.message }); },
    );
    return () => { gone = true; };
  }, [key, remote]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!remote) {
    const ids = new Set(q.scope().map((r) => r.id));
    return { rows: model.TASKS.filter((t) => ids.has(t.rid)).sort((x, y) => x.sched - y.sched), today: true, loading: false };
  }
  return { rows: past.rows, today: false, loading: past.key !== key, truncated: past.truncated, error: past.error };
}

export function Tasks() {
  const { model, S, q, openDrawer } = useDash();
  const c = q.ctx(), a = c.a;
  const log = useTaskLog();
  const where = (t) => (t.zone ? t.zone.floor.building + ' · ' + t.zone.floor.label : '–');
  const sub = log.loading ? 'Loading tasks…' : log.error ? `Could not load tasks: ${log.error}`
    : log.truncated ? `Latest ${fmt(log.rows.length)} tasks shown · use Download data for every task` : 'Start, stop and schedule events · click a task';
  return (
    <Report title={log.today ? (S.range === 1 ? "Today's task log" : "Today's task log (older tasks need the server)") : `Task log · ${q.rangeL()}`} sub={sub}
      rows={log.loading ? [] : log.rows} onRow={(t) => () => openDrawer('task', t.id)}
      stats={<>
        <Stat label="Completion rate" value={fmt(a.compRate, 1) + '%'} sub={q.rangeL()} />
        <Stat label="Completed" value={fmt(a.comp)} sub={`of ${fmt(a.sched)} scheduled`} />
        <Stat label="Stopped" value={fmt(a.stop)} sub="ended before finishing" />
        <Stat label="Missed" value={fmt(a.miss)} sub="never started" />
      </>}
      charts={<>
        <Card title="Task outcomes per day" sub="Click a day">
          <ChartBox type="bar" labels={c.labels} opts={{ stacked: 1, click: (i) => openDrawer('day', c.days[i]) }} datasets={[
            { label: 'Completed', data: c.per.map((p) => p.comp), backgroundColor: C.navy }, { label: 'Stopped', data: c.per.map((p) => p.stop), backgroundColor: C.warn }, { label: 'Missed', data: c.per.map((p) => p.miss), backgroundColor: C.bad }]} />
        </Card>
        <Card title="Completion rate by robot" sub={q.rangeL() + ' · click a robot'}>
          <ChartBox type="bar" labels={c.by.map((x) => x.r.name)} datasets={[{ label: 'Completion %', data: c.by.map((x) => +x.a.compRate.toFixed(1)), backgroundColor: C.cyan }]} opts={{ horiz: 1, max: 100, click: (i) => openDrawer('robot', c.by[i].r.id) }} />
        </Card>
      </>}
      cols={[
        ...(log.today ? [] : [{ h: 'Date', f: (t) => fmtD(t.sched) }]),
        { h: 'Scheduled', f: (t) => hm(t.sched) }, { h: 'Work order', f: (t) => <Mono>{t.id}</Mono> }, { h: 'Robot', f: (t) => <b>{model.RB[t.rid].name}</b> },
        { h: 'Zone', f: (t) => t.zone?.name || t.zoneId || '–' }, { h: 'Floor', f: where }, { h: 'Mode', f: (t) => t.mode },
        { h: 'Duration', n: 1, f: (t) => t.dur + ' min' }, { h: 'Status', f: (t) => <Pill s={t.status} /> }]} />
  );
}

export function Battery() {
  const { q, S, openDrawer } = useDash();
  const c = q.ctx(), a = c.a, on = c.rs.filter((r) => r.status !== 'offline'), n = c.rs.length || 1;
  return (
    <Report title="Battery detail" sub={q.rangeL()} rows={c.by} onRow={(x) => () => openDrawer('robot', x.r.id)}
      stats={<>
        <Stat label="Average battery now" value={on.length ? Math.round(on.reduce((s, r) => s + r.battery, 0) / on.length) + '%' : '–'} sub={`${on.filter((r) => r.battery < 25).length} robots below 25%`} onClick={() => openDrawer('kpi', 'battery')} />
        <Stat label="Battery per 1,000 m²" value={fmt(a.area ? (a.batt / a.area) * 1000 : 0) + '%'} sub="of one full charge" />
        <Stat label="Charging cycles" value={fmt(a.cycles)} sub={q.rangeL()} />
        <Stat label="Low-battery stops" value={fmt(a.lowStops)} sub="tasks interrupted" />
      </>}
      charts={<>
        <Card title="Battery consumed per robot per day" sub="% of a full charge · click a day">
          <ChartBox type="line" labels={c.labels} datasets={[{ label: 'Battery used (%)', data: c.per.map((p) => Math.round(p.batt / n)), borderColor: C.warn, backgroundColor: soft(C.warn) }]} opts={{ click: (i) => openDrawer('day', c.days[i]) }} />
        </Card>
        <Card title="Charging cycles by robot" sub={q.rangeL() + ' · click a robot'}>
          <ChartBox type="bar" labels={c.by.map((x) => x.r.name)} datasets={[{ label: 'Charging cycles', data: c.by.map((x) => x.a.cycles), backgroundColor: C.navy }]} opts={{ horiz: 1, click: (i) => openDrawer('robot', c.by[i].r.id) }} />
        </Card>
      </>}
      cols={useRobotCols([
        { h: 'Level now', f: (x) => <Bat b={x.r.battery} /> }, { h: 'Charging', f: (x) => (x.r.status === 'charging' ? 'Yes' : 'No') },
        { h: 'Runtime left', n: 1, f: (x) => fmt((x.r.battery / 100) * 6, 1) + ' h' }, { h: 'Used / day', n: 1, f: (x) => fmt(x.a.batt / S.range) + '%' },
        { h: 'Cycles', n: 1, f: (x) => x.a.cycles }, { h: 'Lifetime cycles', n: 1, f: (x) => x.r.cycles }, { h: 'Low-battery stops', n: 1, f: (x) => x.a.lowStops }])} />
  );
}

export function Uptime() {
  const { q, openDrawer } = useDash();
  const c = q.ctx(), a = c.a;
  return (
    <Report title="Connectivity detail" sub={q.rangeL()} rows={c.by} onRow={(x) => () => openDrawer('robot', x.r.id)}
      stats={<>
        <Stat label="Fleet uptime" value={fmt(a.uptime, 2) + '%'} sub={q.rangeL()} />
        <Stat label="Offline hours" value={fmt(a.off, 1)} sub="across selected robots" />
        <Stat label="Disconnect events" value={fmt(a.disc)} sub="onlineStatus changes" />
        <Stat label="Online now" value={`${c.rs.filter((r) => r.status !== 'offline').length}/${c.rs.length}`} sub="robots reporting" onClick={() => openDrawer('kpi', 'active')} />
      </>}
      charts={<>
        <Card title="Uptime per day" sub="% of time online · click a day">
          <ChartBox type="line" labels={c.labels} datasets={[{ label: 'Uptime (%)', data: c.per.map((p) => +p.uptime.toFixed(2)), borderColor: C.ok, backgroundColor: soft(C.ok) }]} opts={{ click: (i) => openDrawer('day', c.days[i]) }} />
        </Card>
        <Card title="Uptime by robot" sub={q.rangeL() + ' · click a robot'}>
          <ChartBox type="bar" labels={c.by.map((x) => x.r.name)} datasets={[{ label: 'Uptime %', data: c.by.map((x) => +x.a.uptime.toFixed(2)), backgroundColor: C.cyan }]} opts={{ horiz: 1, max: 100, click: (i) => openDrawer('robot', c.by[i].r.id) }} />
        </Card>
      </>}
      cols={useRobotCols([
        { h: 'onlineStatus', f: (x) => (x.r.status === 'offline' ? <Pill s="offline" /> : <Pill s="idle">Online</Pill>) },
        { h: 'Uptime', n: 1, f: (x) => fmt(x.a.uptime, 2) + '%' }, { h: 'Offline h', n: 1, f: (x) => fmt(x.a.off, 1) }, { h: 'Disconnects', n: 1, f: (x) => x.a.disc },
        { h: 'Last seen', f: (x) => (x.r.status === 'offline' ? hm(x.r.lastSeen) + ' today' : 'Now') }, { h: 'Firmware', f: (x) => x.r.fw }])} />
  );
}

export function Faults() {
  const { model, q, openDrawer } = useDash();
  const c = q.ctx(), a = c.a, fs = q.faultsIn(c.rs).sort((x, y) => x.day - y.day), dur = fs.reduce((s, f) => s + f.dur, 0);
  const types = model.FTYPES.map((t) => ({ t, n: fs.filter((f) => f.code === t[0]).length })).filter((x) => x.n).sort((x, y) => y.n - x.n);
  return (
    <Report title="Fault history" sub="Abnormal hardware states · click an event" rows={fs} onRow={(f) => () => openDrawer('fault', f.id)}
      stats={<>
        <Stat label="Total faults" value={fs.length} sub={`${fs.filter((f) => f.open).length} open now`} />
        <Stat label="Downtime" value={fmt(dur / 60, 1) + ' h'} sub={q.rangeL()} />
        <Stat label="MTBF" value={fs.length ? fmt((a.hrs - a.off - a.fault) / fs.length) + ' h' : '–'} sub="mean time between faults" />
        <Stat label="MTTR" value={fs.length ? fmt(dur / fs.length) + ' min' : '–'} sub="mean time to recover" />
      </>}
      charts={<>
        <Card title="Faults by type" sub="Click a type to list its events">
          <ChartBox type="bar" labels={types.map((x) => x.t[1])} datasets={[{ label: 'Faults', data: types.map((x) => x.n), backgroundColor: C.bad }]} opts={{ horiz: 1, click: (i) => openDrawer('ftype', types[i].t[0]) }} />
        </Card>
        <Card title="Fault downtime per day" sub="Minutes · click a day">
          <ChartBox type="bar" labels={c.labels} datasets={[{ label: 'Downtime (min)', data: c.per.map((p) => Math.round(p.fault * 60)), backgroundColor: C.navy }]} opts={{ click: (i) => openDrawer('day', c.days[i]) }} />
        </Card>
      </>}
      cols={[
        { h: 'Date', f: (f) => q.day(f.day) }, { h: 'Time', f: (f) => f.time }, { h: 'Robot', f: (f) => <b>{model.RB[f.rid].name}</b> },
        { h: 'Code', f: (f) => <Mono>{f.code}</Mono> }, { h: 'Fault', f: (f) => f.type }, { h: 'Zone', f: (f) => f.zone.name },
        { h: 'Downtime', n: 1, f: (f) => f.dur + ' min' }, { h: 'State', f: (f) => <Pill s={f.open ? 'open' : 'resolved'} /> }]} />
  );
}

export function Coverage() {
  const { model, S, set, q, openDrawer } = useDash();
  const t = useCsvTable();
  const fl = q.scopeFloors(), zs = fl.flatMap((f) => f.zones).map((z) => ({ id: z.id, z, s: q.zoneStat(z) }));
  const fcov = (f) => { const x = f.zones.map(q.zoneStat); return x.reduce((s, v, i) => s + v.cov * f.zones[i].area, 0) / f.zones.reduce((s, z) => s + z.area, 0); };
  const f = fl.includes(model.FB[S.covFloor]) ? model.FB[S.covFloor] : fl[0];
  const ta = zs.reduce((s, x) => s + x.z.area, 0), ca = zs.reduce((s, x) => s + (x.z.area * x.s.cov) / 100, 0);
  return (
    <>
      <Stats>
        <Stat label="Average coverage" value={fmt(ta ? (ca / ta) * 100 : 0, 1) + '%'} sub={'area-weighted, ' + q.rangeL().toLowerCase()} />
        <Stat label="Zones below 85%" value={zs.filter((x) => x.s.cov < 85).length} sub={`of ${zs.length} zones`} />
        <Stat label="Floor area in plan" value={fmt(ta) + ' m²'} sub={`${fl.length} floors`} />
        <Stat label="Cleaning passes" value={fmt(zs.reduce((s, x) => s + x.s.done, 0))} sub={`of ${fmt(zs.reduce((s, x) => s + x.s.planned, 0))} planned`} />
      </Stats>
      <div className="grid g2">
        <Card title="Coverage by floor" sub="% of planned area cleaned · click a floor">
          <ChartBox type="bar" labels={fl.map((x) => `${x.siteShort} ${x.building} ${x.floor}`)}
            datasets={[{ label: 'Coverage %', data: fl.map((x) => +fcov(x).toFixed(1)), backgroundColor: fl.map((x) => (x === f ? C.navy : C.cyan)) }]}
            opts={{ horiz: 1, max: 100, tall: 1, click: (i) => openDrawer('floor', fl[i].key) }} />
        </Card>
        <Card title="Zone coverage map" sub={f ? `${model.SB[f.site].name} · ${f.building} · ${f.label} · click a zone` : ''}>
          {f ? (
            <>
              <Tabs value={f.key} onChange={(id) => set({ covFloor: id })} items={fl.slice(0, 12).map((x) => ({ id: x.key, label: `${S.site === 'ALL' ? x.siteShort + ' ' : ''}${x.building} ${x.floor}` }))} />
              <FloorMap f={f} cov />
              <CoverageLegend />
            </>
          ) : null}
        </Card>
      </div>
      <Card title="Zone-wise coverage" sub={q.rangeL()} extra={t.csv}>
        <DataTable tableRef={t.ref} rows={zs} onRow={(x) => () => openDrawer('zone', x.z.id)} cols={[
          { h: 'Site', f: (x) => model.SB[x.z.floor.site].name }, { h: 'Building', f: (x) => x.z.floor.building }, { h: 'Floor', f: (x) => x.z.floor.label },
          { h: 'Zone', f: (x) => <b>{x.z.name}</b> }, { h: 'Area ID', f: (x) => <Mono>{x.z.id}</Mono> }, { h: 'Area m²', n: 1, f: (x) => x.z.area },
          { h: 'Planned', n: 1, f: (x) => x.s.planned }, { h: 'Completed', n: 1, f: (x) => x.s.done }, { h: 'Coverage', n: 1, f: (x) => x.s.cov + '%' },
          { h: 'Last cleaned', n: 1, f: (x) => lastCleaned(x.s.last) }]} />
      </Card>
    </>
  );
}

export function Robots() {
  const { q, openDrawer } = useDash();
  const t = useCsvTable();
  const c = q.ctx(), by = c.by.map((x) => ({ ...x, sc: score(x.a) })).sort((x, y) => y.sc - x.sc), avg = by.reduce((s, x) => s + x.sc, 0) / (by.length || 1);
  const cols = useRobotCols([
    { h: 'Status', f: (x) => <Pill s={x.r.status} /> }, { h: 'Utilization', n: 1, f: (x) => fmt(x.a.util, 1) + '%' }, { h: 'Area m²', n: 1, f: (x) => fmt(x.a.area) },
    { h: 'Completion', n: 1, f: (x) => fmt(x.a.compRate, 1) + '%' }, { h: 'Uptime', n: 1, f: (x) => fmt(x.a.uptime, 1) + '%' }, { h: 'Faults', n: 1, f: (x) => x.a.nf },
    { h: 'Score', n: 1, f: (x) => <b>{x.sc}</b> }]);
  return (
    <>
      <Stats>
        {by.length ? <>
          <Stat label="Top performer" value={by[0].r.name} sub={'score ' + by[0].sc} onClick={() => openDrawer('robot', by[0].r.id)} />
          <Stat label="Needs attention" value={by[by.length - 1].r.name} sub={'score ' + by[by.length - 1].sc} onClick={() => openDrawer('robot', by[by.length - 1].r.id)} />
        </> : null}
        <Stat label="Average score" value={fmt(avg)} sub="out of 100" />
        <Stat label="Below 75" value={by.filter((x) => x.sc < 75).length} sub="robots to review" />
      </Stats>
      <Card title="Performance score by robot" sub="Weighted: completion 30%, utilization 25%, uptime 25%, reliability 20% · click a robot">
        <ChartBox type="bar" labels={by.map((x) => x.r.name)} datasets={[{ label: 'Score', data: by.map((x) => x.sc), backgroundColor: by.map((x) => (x.sc < 75 ? C.warn : C.navy)) }]}
          opts={{ max: 100, tall: 1, click: (i) => openDrawer('robot', by[i].r.id) }} />
      </Card>
      <Card title="Robot scorecard" sub={q.rangeL()} extra={t.csv}>
        <DataTable tableRef={t.ref} rows={by} cols={cols} onRow={(x) => () => openDrawer('robot', x.r.id)} />
      </Card>
    </>
  );
}

export function Schedule() {
  const { q, S, openDrawer } = useDash();
  const c = q.ctx(), a = c.a, dn = [...Array(S.range)].map((_, i) => ({ id: i, d: i, a: q.D(i, c.rs) }));
  return (
    <Report title="Daily plan vs actual" sub={q.rangeL()} rows={dn} onRow={(x) => () => openDrawer('day', x.d)}
      stats={<>
        <Stat label="Scheduled" value={fmt(a.sched)} sub={q.rangeL()} />
        <Stat label="Completed" value={fmt(a.comp)} sub="finished as planned" />
        <Stat label="Gap" value={fmt(a.sched - a.comp)} sub={`${a.stop} stopped · ${a.miss} missed`} />
        <Stat label="Schedule adherence" value={fmt(a.compRate, 1) + '%'} sub="completed ÷ scheduled" />
      </>}
      charts={<>
        <Card title="Scheduled vs completed per day" sub="Click a day">
          <ChartBox type="bar" labels={c.labels} datasets={[{ label: 'Scheduled', data: c.per.map((p) => p.sched), backgroundColor: C.sky }, { label: 'Completed', data: c.per.map((p) => p.comp), backgroundColor: C.navy }]} opts={{ click: (i) => openDrawer('day', c.days[i]) }} />
        </Card>
        <Card title="Unfinished tasks by robot" sub="Scheduled minus completed · click a robot">
          <ChartBox type="bar" labels={c.by.map((x) => x.r.name)} opts={{ horiz: 1, stacked: 1, click: (i) => openDrawer('robot', c.by[i].r.id) }}
            datasets={[{ label: 'Stopped', data: c.by.map((x) => x.a.stop), backgroundColor: C.warn }, { label: 'Missed', data: c.by.map((x) => x.a.miss), backgroundColor: C.bad }]} />
        </Card>
      </>}
      cols={[
        { h: 'Date', f: (x) => <b>{q.day(x.d)}</b> }, { h: 'Scheduled', n: 1, f: (x) => x.a.sched }, { h: 'Completed', n: 1, f: (x) => x.a.comp },
        { h: 'Stopped', n: 1, f: (x) => x.a.stop }, { h: 'Missed', n: 1, f: (x) => x.a.miss }, { h: 'Adherence', n: 1, f: (x) => fmt(x.a.compRate, 1) + '%' },
        { h: 'Area m²', n: 1, f: (x) => fmt(x.a.area) }]} />
  );
}
