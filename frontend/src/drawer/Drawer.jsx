// Right-hand drill-down panel. Every clickable KPI, chart point, row and map
// element opens one of these panels by [type, id].

import { useEffect, useRef } from 'react';
import { CB, COMPS, STATES, STL } from '../domain/constants.js';
import { DAY, fmt, fmtD, hm, lastCleaned, lvl } from '../domain/format.js';
import { pastTasks } from '../domain/taskHistory.js';
import { compInfo } from '../domain/metrics.js';
import { useDash } from '../state/DashboardContext.jsx';
import { DataTable } from '../components/DataTable.jsx';
import { FloorMap } from '../components/FloorMap.jsx';
import { CompBar, CompPill, CompRow, ContractMini, ExpiryRows } from '../components/maintenance.jsx';
import { Photo } from '../components/Photo.jsx';
import { FaultRow, KV, Note, Pill, Prog, Ring, RobotRow, Rows, Section, TaskRow } from '../components/ui.jsx';
import { KDEF } from '../views/Overview.jsx';
import { RobotRecord } from '../views/tenant/RobotRecord.jsx';
import { UpkeepPanel } from '../components/Upkeep.jsx';

const code = (v) => <code>{v}</code>;

function RobotLive({ r, d }) {
  const t = r.task, st = STATES[r.status];
  return (
    <>
      <Section h="Live location">
        <KV items={[['Site', d.model.SB[r.site].name], ['Building', r.floor.building], ['Floor', r.floor.label], ['Zone', r.zone.name], ['Area ID', code(r.zone.id)],
          ['mapId', code(r.floor.mapId)], ['positionX', r.x.toFixed(2) + ' m'], ['positionY', r.y.toFixed(2) + ' m'], ['Last seen', r.status === 'offline' ? hm(r.lastSeen) : 'Now']]} />
      </Section>
      <Section h="Active cleaning task">
        {t ? (
          <>
            <KV items={[['Work order', code(t.id)], ['Mode', t.mode], ['Started', hm(t.sched)]]} />
            <Prog pct={Math.round(r.progress * 100)} style={{ marginTop: 10 }} />
          </>
        ) : <Note>{r.status === 'fault' && r.fault ? <>Stopped by fault <b>{r.fault.code}</b>: {r.fault.type}</> : 'No task assigned right now.'}</Note>}
      </Section>
      <Section h="Battery">
        <Prog pct={r.battery} cls={lvl(r.battery)}>{Math.round(r.battery)}%</Prog>
        <div style={{ marginTop: 10 }}>
          <KV items={[['Charging flag', r.status === 'charging' ? 'true' : 'false'], ['Runtime left', `~${fmt((r.battery / 100) * 6, 1)} h`], ['Charging cycles', r.cycles], ['Low-battery stops', r.lowStops]]} />
        </div>
      </Section>
      <Section h="Operating status fields">
        <KV items={[['onlineStatus', code(r.status === 'offline' ? 'OFFLINE' : 'ONLINE')], ...['hardwareState', 'globalState', 'mainState', 'subState', 'childState'].map((k, i) => [k, code(st[i])])]} />
      </Section>
    </>
  );
}

const robotList = (list, empty) => <Rows empty={empty}>{list.map((r) => <RobotRow key={r.id} r={r} />)}</Rows>;

/** Panel renderers: (id, d) => [title, subtitle, body] */
const DR = {
  kpi(id, d) {
    const k = KDEF[id], rs = d.q.scope();
    if (id === 'upcoming') {
      const up = d.q.upcoming(rs);
      return [k[0], k[1], <Section h={`${up.length} tasks scheduled`}><Rows empty="Nothing scheduled.">{up.map((t) => <TaskRow key={t.id} t={t} />)}</Rows></Section>];
    }
    if (id === 'location') {
      const fl = [...new Set(rs.map((r) => r.floor))];
      return [k[0], k[1], fl.map((f) => (
        <Section key={f.key} h={`${d.model.SB[f.site].name} · ${f.building} · ${f.label}`}>
          {robotList(rs.filter((r) => r.floor === f))}
          <div className="acts" style={{ marginTop: 8 }}><button className="btn" onClick={() => d.showFloor(f.key)}>Open this floor on the map</button></div>
        </Section>
      ))];
    }
    let list = rs.filter(k[2]);
    if (id === 'battery') list = [...list].sort((a, b) => a.battery - b.battery);
    return [k[0], k[1], <Section h={`${list.length} robot${list.length === 1 ? '' : 's'}`}>{robotList(list, 'No robots in this state.')}</Section>];
  },
  status(s, d) {
    const list = d.q.scope().filter((r) => r.status === s);
    return [STL[s] + ' robots', `${list.length} in the current selection`, <Section h="Robots">{robotList(list, 'None right now.')}</Section>];
  },
  robot(id, d) {
    const r = d.model.RB[id], a7 = d.q.sumDays([r], 0, 7);
    const ts = d.model.TASKS.filter((t) => t.rid === id).sort((a, b) => a.sched - b.sched);
    const fs = d.model.FAULTS.filter((f) => f.rid === id).sort((a, b) => a.day - b.day).slice(0, 5);
    return [r.name, `${r.model} · serial ${r.id} · firmware ${r.fw}`, <>
      <div className={`dhero st-${r.status}`}>
        <span className="rduo">
          <span className="rshow"><img src="/img/c40-front.jpg" alt="Keenon C40 robot, front view" /></span>
          <span className="rshow"><img src="/img/c40-angle.jpg" alt="Keenon C40 robot, three-quarter view" /></span>
        </span>
        <div className="drings">
          <Ring v={Math.round(r.battery)} label="Battery" color={r.battery < 25 ? '#FF5C6C' : r.battery < 50 ? '#FFB547' : '#2BD9A0'} />
          <Ring v={d.q.robotScore(r)} label="Score" />
        </div>
      </div>
      <div className="acts">
        <Pill s={r.status} />
        <button className="btn pri" onClick={() => d.track(id)}>Track on map</button>
        <button className="btn" onClick={() => d.only(id)}>Filter dashboard to this robot</button>
      </div>
      {r.dbId ? <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}><RobotRecord dbId={r.dbId} /></div> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}><RobotLive r={r} d={d} /></div>
      <Section h="Position on floor map"><FloorMap f={r.floor} all hl={r.zone.id} /></Section>
      <Section h="Components and remaining life">
        <div className="cgrid">
          {COMPS.map((c) => {
            const i = compInfo(r, c);
            return (
              <button key={c.k} className="ccard" onClick={() => d.openDrawer('comp', `${r.id}|${c.k}`)}>
                <Photo k={c.k} cls="thumb" upload={false} /><span className="rn"><b>{c.n}</b><CompBar i={i} /><small>{i.txt}</small></span>
              </button>
            );
          })}
        </div>
      </Section>
      {r.dbId ? null : <Section h="Maintenance contract"><ContractMini r={r} /></Section>}
      <Section h="Last 7 days">
        <KV items={[['Utilization', fmt(a7.util, 1) + '%'], ['Area cleaned', fmt(a7.area) + ' m²'], ['Completion', fmt(a7.compRate, 1) + '%'], ['Uptime', fmt(a7.uptime, 1) + '%'],
          ['Productivity', fmt(a7.prod) + ' m²/h'], ['Tasks done', `${a7.comp}/${a7.sched}`]]} />
      </Section>
      <Section h="Today's tasks"><Rows>{ts.map((t) => <TaskRow key={t.id} t={t} />)}</Rows></Section>
      <Section h="Recent faults">{fs.length ? <Rows>{fs.map((f) => <FaultRow key={f.id} f={f} />)}</Rows> : <Note>No faults in the last 30 days.</Note>}</Section>
    </>];
  },
  day(dd, d) {
    const day = +dd, rs = d.q.scope(), a = d.q.D(day, rs), H = d.model.H;
    const fs = d.model.FAULTS.filter((f) => f.day === day && rs.some((r) => r.id === f.rid));
    return [d.q.day(day) + (day === 0 ? ' (today so far)' : ''), `${rs.length} robots in selection`, <>
      <Section h="Day summary">
        <KV items={[['Scheduled', a.sched], ['Completed', a.comp], ['Stopped / missed', `${a.stop} / ${a.miss}`], ['Area cleaned', fmt(a.area) + ' m²'], ['Cleaning hours', fmt(a.run, 1)],
          ['Utilization', fmt(a.util, 1) + '%'], ['Uptime', fmt(a.uptime, 1) + '%'], ['Battery used', `${fmt(a.batt / (rs.length || 1))}% / robot`], ['Faults', fs.length]]} />
      </Section>
      <Section h="By robot">
        <DataTable rows={rs} onRow={(r) => () => d.openDrawer('robot', r.id)} cols={[
          { h: 'Robot', f: (r) => <b>{r.name}</b> }, { h: 'Tasks', n: 1, f: (r) => H[r.id][day].comp + '/' + H[r.id][day].sched }, { h: 'Area m²', n: 1, f: (r) => fmt(H[r.id][day].area) },
          { h: 'Clean h', n: 1, f: (r) => fmt(H[r.id][day].run, 1) }, { h: 'Offline h', n: 1, f: (r) => fmt(H[r.id][day].off, 1) }]} />
      </Section>
      {fs.length ? <Section h="Faults that day"><Rows>{fs.map((f) => <FaultRow key={f.id} f={f} />)}</Rows></Section> : null}
    </>];
  },
  zone(id, d) {
    const z = d.model.ZB[id], f = z.floor, s = d.q.zoneStat(z);
    const here = d.model.ROBOTS.filter((r) => r.zone === z && ['cleaning', 'fault', 'transit'].includes(r.status));
    const ts = d.model.TASKS.filter((t) => t.zone === z).sort((a, b) => a.sched - b.sched);
    return [z.name, `${d.model.SB[f.site].name} · ${f.building} · ${f.label}`, <>
      <Section h="Zone">
        <KV items={[['Area ID', code(z.id)], ['mapId', code(f.mapId)], ['Floor area', z.area + ' m²'], ['Coverage', s.cov + '%'], ['Passes', `${s.done} of ${s.planned}`], ['Last cleaned', lastCleaned(s.last)]]} />
        <div className="acts" style={{ marginTop: 10 }}><button className="btn pri" onClick={() => d.showFloor(f.key)}>Open floor on the map</button></div>
      </Section>
      <Section h="Robots in this zone now">{here.length ? robotList(here) : <Note>No robot is working here right now.</Note>}</Section>
      <Section h="Today's tasks for this zone">{ts.length ? <Rows>{ts.map((t) => <TaskRow key={t.id} t={t} />)}</Rows> : <Note>No tasks today.</Note>}</Section>
      <Section h="Location"><FloorMap f={f} all hl={z.id} /></Section>
    </>];
  },
  floor(k, d) {
    const f = d.model.FB[k];
    return [`${f.building} · ${f.label}`, `${d.model.SB[f.site].name} · map ${f.mapId}`, <>
      <Section h="Zone coverage"><FloorMap f={f} cov /></Section>
      <Section h="Zones">
        <DataTable rows={f.zones} onRow={(z) => () => d.openDrawer('zone', z.id)} cols={[
          { h: 'Zone', f: (z) => <b>{z.name}</b> }, { h: 'm²', n: 1, f: (z) => z.area },
          { h: 'Passes', n: 1, f: (z) => { const s = d.q.zoneStat(z); return s.done + '/' + s.planned; } }, { h: 'Coverage', n: 1, f: (z) => d.q.zoneStat(z).cov + '%' }]} />
      </Section>
      <Section h="Robots on this floor">{robotList(d.model.ROBOTS.filter((r) => r.floor === f), 'None assigned.')}</Section>
    </>];
  },
  task(id, d) {
    const t = d.model.TASKS.find((x) => x.id === id) || pastTasks.get(id), r = d.model.RB[t.rid], z = t.zone, f = z?.floor;
    const today = new Date().toDateString() === t.sched.toDateString();
    return [`${z?.name || 'Zone ' + (t.zoneId || '–')} · ${t.mode}`, `Work order ${t.id}`, <>
      <Section h="Task">
        <div className="acts" style={{ marginBottom: 10 }}><Pill s={t.status} /></div>
        <KV items={[['Scheduled', (today ? '' : fmtD(t.sched) + ' ') + hm(t.sched)], ['Planned duration', t.dur + ' min'], ['Cleaning mode', t.mode],
          f ? ['Building', f.building] : null, f ? ['Floor', f.label] : null, z ? ['Area', z.area + ' m²'] : null, t.area != null ? ['Area cleaned', t.area + ' m²'] : null,
          ['Area ID', code(z?.id || t.zoneId || '–')], t.reason ? ['Reason', t.reason] : null]} />
        {t.status === 'running' ? <Prog pct={Math.round(r.progress * 100)} style={{ marginTop: 10 }} /> : null}
      </Section>
      <Section h="Assigned robot"><Rows><RobotRow r={r} /></Rows></Section>
      {f ? <Section h="Zone"><FloorMap f={f} all hl={z.id} /></Section> : null}
    </>];
  },
  fault(id, d) {
    const f = d.model.FAULTS.find((x) => x.id === id), r = d.model.RB[f.rid];
    return [f.type, `Fault ${f.code} · ${d.q.day(f.day)} ${f.time}`, <>
      <Section h="Event">
        <div className="acts" style={{ marginBottom: 10 }}><Pill s={f.open ? 'open' : 'resolved'} /></div>
        <KV items={[['Event ID', code(f.id)], ['Code', code(f.code)], ['hardwareState', code('ABNORMAL')], ['Zone', f.zone.name], ['Floor', `${f.zone.floor.building} · ${f.zone.floor.label}`],
          ['Downtime', `${f.dur} min${f.open ? ' so far' : ''}`]]} />
      </Section>
      <Section h="Robot"><Rows><RobotRow r={r} /></Rows></Section>
      <Section h="Where it happened"><FloorMap f={f.zone.floor} all hl={f.zone.id} /></Section>
    </>];
  },
  ftype(c, d) {
    const t = d.model.FTYPES.find((x) => x[0] === c), fs = d.q.faultsIn().filter((f) => f.code === c).sort((a, b) => a.day - b.day);
    return [t[1], `Fault ${c} · ${d.q.rangeL()}`, <Section h={`${fs.length} events · ${fs.reduce((s, f) => s + f.dur, 0)} min downtime`}><Rows>{fs.map((f) => <FaultRow key={f.id} f={f} />)}</Rows></Section>];
  },
  site(id, d) {
    const s = d.model.SB[id], rs = d.model.ROBOTS.filter((r) => r.site === id), a = d.q.A(rs);
    return [s.name, `${rs.length} robots · ${s.floors.length} floors · ${d.q.rangeL()}`, <>
      <div className="acts"><button className="btn pri" onClick={() => d.setSite(id)}>View this site&apos;s dashboard</button></div>
      <Section h="Consolidated performance">
        <KV items={[['Utilization', fmt(a.util, 1) + '%'], ['Area cleaned', fmt(a.area) + ' m²'], ['Completion', fmt(a.compRate, 1) + '%'], ['Uptime', fmt(a.uptime, 1) + '%'],
          ['Productivity', fmt(a.prod) + ' m²/h'], ['Faults', d.q.faultsIn(rs).length]]} />
      </Section>
      <Section h="Robots">{robotList(rs)}</Section>
    </>];
  },
  comp(id, d) {
    const [rid, k] = id.split('|'), r = d.model.RB[rid], c = CB[k], i = compInfo(r, c), inv = k === 'sewage' || k === 'dustbag';
    const fleet = d.q.scope().map((x) => ({ x, i: compInfo(x, c) })).sort((a, b) => (inv ? b.i.pct - a.i.pct : a.i.pct - b.i.pct));
    const detail = c.life
      ? [['Remaining life', i.pct + '%'], ['Hours used', i.o.used + ' h'], ['Hours left', Math.max(0, c.life - i.o.used) + ' h'], ['Rated life', `${c.life} h or ${c.mo} months`],
        ['Installed', fmtD(new Date(d.model.NOW.getTime() - i.o.installed * DAY))], ['Est. replacement', d.q.dueDate(r, c, i)]]
      : [[inv ? 'Fill level' : k === 'battery' ? 'Health' : 'Remaining', i.txt], ['Specification', c.spec],
        ...(k === 'fresh' ? [['Est. area left', fmt((16 * r.cleanW) / 100 / 0.035) + ' m²']] : k === 'battery' ? [['Charge now', Math.round(r.battery) + '%'], ['Charging cycles', r.cycles]] : [])];
    return [c.n, `${r.name} · ${c.life ? `rated ${c.mo} months / ${c.life} h` : c.spec}`, <>
      <Photo k={k} cls="big" />
      <Section h="Status">
        <div className="acts" style={{ marginBottom: 10 }}><CompPill i={i} /></div>
        <div className="prog"><CompBar i={i} /><b>{i.pct}%</b></div>
        <div style={{ marginTop: 10 }}><KV items={detail} /></div>
      </Section>
      <Section h="Weekly cleaning">
        <div className="acts"><Pill s={i.cl.od ? 'missed' : 'completed'}>{i.cl.od ? 'Overdue' : 'On schedule'}</Pill><span>{i.cl.t} · clean at least once a week</span></div>
      </Section>
      <UpkeepPanel key={id} r={r} k={k} />
      <Section h="Robot"><Rows><RobotRow r={r} /></Rows></Section>
      <Section h="Same part across the fleet"><Rows>{fleet.map((f) => <CompRow key={f.x.id} r={f.x} c={c} i={f.i} />)}</Rows></Section>
    </>];
  },
  ctype(k, d) {
    const c = CB[k], inv = k === 'sewage' || k === 'dustbag', fl = d.q.scope().map((x) => ({ x, i: compInfo(x, c) })).sort((a, b) => (inv ? b.i.pct - a.i.pct : a.i.pct - b.i.pct));
    return [c.n, (c.life ? `Rated life ${c.mo} months / ${c.life} h` : c.spec) + ' · clean at least once a week', <>
      <Photo k={k} cls="big" />
      <Section h={`${fl.filter((f) => f.i.st !== 'good').length} of ${fl.length} robots need attention`}><Rows>{fl.map((f) => <CompRow key={f.x.id} r={f.x} c={c} i={f.i} />)}</Rows></Section>
    </>];
  },
  contract(rid, d) {
    const r = d.model.RB[rid], a = r.amc, s = d.q.cst(r);
    return [a ? `${a.type} contract` : 'No maintenance contract', `${r.name} · ${d.model.SB[r.site].name}`, <>
      {a ? <>
        <Section h="Contract">
          <div className="acts" style={{ marginBottom: 10 }}><Pill s={s.c}>{s.l}</Pill></div>
          <KV items={[['Type', a.type === 'AMC' ? 'Annual Maintenance Contract' : 'Comprehensive Maintenance Contract'], ['Contract no.', code(a.no)], ['Provider', a.provider],
            ['Valid from', fmtD(a.start)], ['Valid until', fmtD(a.end)], [s.d < 0 ? 'Expired' : 'Days left', Math.abs(s.d) + ' days' + (s.d < 0 ? ' ago' : '')],
            ['PM visits', `${a.done} of ${a.visits} done`], ['Next PM visit', a.next && s.d >= 0 ? fmtD(a.next) : '–']]} />
        </Section>
        <Section h="Coverage"><Note>{a.scope}</Note></Section>
      </> : <Section h="Contract"><Note>This robot has no AMC or CMC on record, so repairs would be billed per visit.</Note></Section>}
      <Section h="Robot"><Rows><RobotRow r={r} /></Rows></Section>
    </>];
  },
  cstat(k, d) {
    const L = { active: 'Active contracts', soon: 'Contracts expiring within 60 days', expired: 'Expired contracts', none: 'Robots without a contract' };
    const rs = d.q.scope().filter((r) => d.q.cst(r).k === k);
    return [L[k], `${rs.length} robots in the current selection`, <Section h="Robots"><Rows><ExpiryRows rs={rs} /></Rows></Section>];
  },
};

export function Drawer() {
  const d = useDash();
  const body = useRef(null);
  const key = d.drawer ? d.drawer.join(':') : '';
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [key]);
  let content = null;
  if (d.drawer) {
    try { content = DR[d.drawer[0]](d.drawer[1], d); } catch (e) { console.error(e); content = ['Not available', '', <Note>This item could not be shown.</Note>]; }
  }
  const [title, sub, main] = content || ['', '', null];
  return (
    <aside className="drawer" aria-live="polite" aria-hidden={!d.drawer}>
      <header>
        <div><h2>{title}</h2><p>{sub}</p></div>
        <button className="x" onClick={d.closeDrawer} aria-label="Close panel">✕</button>
      </header>
      <div className="dbody" ref={body}>{main}</div>
    </aside>
  );
}
