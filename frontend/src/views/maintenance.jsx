// Maintenance pages: component lifecycle, water tanks, AMC/CMC contracts.

import { C, CB, COMPS } from '../domain/constants.js';
import { DAY, fmt, fmtD } from '../domain/format.js';
import { compInfo, SLV } from '../domain/metrics.js';
import { useDash } from '../state/DashboardContext.jsx';
import { ChartBox } from '../components/ChartBox.jsx';
import { DataTable, useCsvTable } from '../components/DataTable.jsx';
import { CompPill, ExpiryRows } from '../components/maintenance.jsx';
import { Photo } from '../components/Photo.jsx';
import { Card, Mono, Pill, Rows, Stat, Stats } from '../components/ui.jsx';
import { ContractList } from './tenant/ContractList.jsx';
import { UpkeepLog } from '../components/Upkeep.jsx';
import { EmptyFleet } from './tenant/EmptyFleet.jsx';

export function Components() {
  const { q, openDrawer } = useDash();
  const t = useCsvTable();
  const rs = q.scope(), all = q.allComps(rs), life = all.filter((x) => x.c.life);
  const LC = COMPS.filter((c) => c.life || c.k === 'battery'), T = COMPS.filter((c) => c.life);
  const sched = [...life].sort((a, b) => a.i.pct - b.i.pct).map((x) => ({ ...x, id: x.r.id + x.c.k }));
  return (
    <>
      <Stats>
        <Stat label="Wear parts tracked" value={life.length} sub={`${rs.length} robots × ${T.length} parts`} />
        <Stat label="Replace now" value={life.filter((x) => x.i.st === 'now').length} sub="under 10% life left" />
        <Stat label="Replace soon" value={life.filter((x) => x.i.st === 'soon').length} sub="under 30% life left" />
        <Stat label="Weekly cleaning overdue" value={all.filter((x) => x.i.cl.od).length} sub="parts not cleaned in 7 days" />
      </Stats>
      <Card title="Remaining life by robot and part" sub="% of rated life left, as reported by the robot · click any cell">
        <div className="tw">
          <table className="heat">
            <thead><tr><th>Robot</th>{LC.map((c) => <th key={c.k} className="n">{c.s}</th>)}</tr></thead>
            <tbody>
              {rs.map((r) => (
                <tr key={r.id}>
                  <td><b>{r.name}</b></td>
                  {LC.map((c) => {
                    const i = compInfo(r, c);
                    return <td key={c.k}><button className={`hc ${i.st}`} title={`${c.n}: ${i.txt}`} onClick={() => openDrawer('comp', `${r.id}|${c.k}`)}>{i.pct}%</button></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="legend">
          <span className="st-completed"><i />30% or more</span><span className="st-stopped"><i />10 to 29%, replace soon</span><span className="st-missed"><i />Under 10%, replace now</span>
        </div>
      </Card>
      <div className="grid g2">
        <Card title="Parts needing replacement by type" sub="Click a bar to see the robots">
          <ChartBox type="bar" labels={T.map((c) => c.s)} opts={{ stacked: 1, tall: 1, click: (i) => openDrawer('ctype', T[i].k) }} datasets={[
            { label: 'Replace now', data: T.map((c) => life.filter((x) => x.c === c && x.i.st === 'now').length), backgroundColor: C.bad },
            { label: 'Replace soon', data: T.map((c) => life.filter((x) => x.c === c && x.i.st === 'soon').length), backgroundColor: C.warn }]} />
        </Card>
        <Card title="Component reference" sub="Capacity or rated life · every part is cleaned at least once a week">
          <div className="refgrid">
            {COMPS.map((c) => (
              <button key={c.k} className="refc" onClick={() => openDrawer('ctype', c.k)}>
                <Photo k={c.k} cls="ref" upload={false} /><b>{c.n}</b><small>{c.life ? `${c.mo} months / ${c.life} h` : c.spec}</small>
              </button>
            ))}
          </div>
        </Card>
      </div>
      <Card title="Replacement and cleaning schedule" sub="Wear parts, shortest remaining life first" extra={t.csv}>
        <DataTable tableRef={t.ref} rows={sched} onRow={(x) => () => openDrawer('comp', `${x.r.id}|${x.c.k}`)} cols={[
          { h: 'Robot', f: (x) => <b>{x.r.name}</b> }, { h: 'Component', f: (x) => x.c.n }, { h: 'Hours used', n: 1, f: (x) => x.i.o.used },
          { h: 'Rated life', n: 1, f: (x) => `${x.c.life} h / ${x.c.mo} mo` }, { h: 'Remaining', n: 1, f: (x) => x.i.pct + '%' },
          { h: 'Est. replacement', f: (x) => q.dueDate(x.r, x.c, x.i) }, { h: 'Weekly cleaning', f: (x) => x.i.cl.t }, { h: 'Status', f: (x) => <CompPill i={x.i} /> }]} />
      </Card>
      <UpkeepLog rs={rs} comps={LC.map((c) => c.k)} title="Parts cleaned and replaced" />
    </>
  );
}

export function Water() {
  const { q, openDrawer } = useDash();
  const t = useCsvTable();
  const c = q.ctx(), rs = c.rs, L = rs.reduce((s, r) => s + (16 * r.cleanW) / 100, 0);
  return (
    <>
      <Stats>
        <Stat label="Fresh water on board" value={fmt(L, 1) + ' L'} sub={`of ${rs.length * 16} L fleet capacity`} />
        <Stat label="Average tank level" value={rs.length ? fmt((L / (rs.length * 16)) * 100) + '%' : '–'} sub="16 L tank per robot" />
        <Stat label="Refill needed" value={rs.filter((r) => r.cleanW < 35).length} sub="robots below 35%" />
        <Stat label="Sewage tanks to empty" value={rs.filter((r) => r.dirtyW > 65).length} sub="above 65% of 14 L" />
      </Stats>
      <Card title="Fresh water tank by robot" sub="Remaining water in each 16 L tank, updated live · click a tank">
        <div className="tanks">
          {rs.map((r) => {
            const i = compInfo(r, CB.fresh);
            return (
              <button key={r.id} className={`tank ${i.st}`} style={{ '--lv': r.cleanW.toFixed(1) + '%' }} onClick={() => openDrawer('comp', `${r.id}|fresh`)}>
                <span className="vessel" /><b>{fmt((16 * r.cleanW) / 100, 1)} L</b><small>{r.name} · <em>{i.pct}%</em></small>
              </button>
            );
          })}
        </div>
        <div className="legend"><span className="st-cleaning"><i />35% or more</span><span className="st-stopped"><i />Refill soon, under 35%</span><span className="st-missed"><i />Refill now, under 15%</span></div>
      </Card>
      <div className="grid g2">
        <Card title="Water used per day" sub="Litres, estimated from area cleaned · click a day">
          <ChartBox type="line" labels={c.labels} datasets={[{ label: 'Water used (L)', data: c.per.map((p) => p.water), borderColor: C.cyan }]} opts={{ click: (i) => openDrawer('day', c.days[i]) }} />
        </Card>
        <Card title="Sewage tank and dust bag" sub="Fill level per robot · click a row">
          <Rows scroll style={{ maxHeight: 250 }}>
            {[...rs].sort((a, b) => b.dirtyW - a.dirtyW).map((r) => {
              const i = compInfo(r, CB.sewage), d = compInfo(r, CB.dustbag);
              return (
                <button key={r.id} className="row" onClick={() => openDrawer('comp', `${r.id}|sewage`)}>
                  <span className="rn"><b>{r.name}</b><small>Sewage {i.txt} · dust bag {d.pct}% full</small></span>
                  <span className="bat"><span className="bar"><i className={SLV[i.st]} style={{ width: Math.max(3, i.pct) + '%' }} /></span>{i.pct}%</span>
                </button>
              );
            })}
          </Rows>
        </Card>
      </div>
      <Card title="Tank status detail" sub="Current levels" extra={t.csv}>
        <DataTable tableRef={t.ref} rows={c.by} onRow={(x) => () => openDrawer('comp', `${x.r.id}|fresh`)} cols={[
          { h: 'Robot', f: (x) => <b>{x.r.name}</b> }, { h: 'Site', f: (x) => q.m.SB[x.r.site].name },
          { h: 'Fresh water', n: 1, f: (x) => fmt((16 * x.r.cleanW) / 100, 1) + ' L' }, { h: 'Level', n: 1, f: (x) => Math.round(x.r.cleanW) + '%' },
          { h: 'Est. area left', n: 1, f: (x) => fmt((16 * x.r.cleanW) / 100 / 0.035) + ' m²' }, { h: 'Sewage', n: 1, f: (x) => fmt((14 * x.r.dirtyW) / 100, 1) + ' L' },
          { h: 'Dust bag', n: 1, f: (x) => Math.round(x.r.dust) + '%' }, { h: 'Tank cleaning', f: (x) => compInfo(x.r, CB.fresh).cl.t },
          { h: 'Status', f: (x) => <CompPill i={compInfo(x.r, CB.fresh)} /> }]} />
      </Card>
      <UpkeepLog rs={rs} comps={['fresh', 'sewage', 'dustbag']} title="Tanks emptied, refilled and cleaned" />
    </>
  );
}

/** The tenant's contracts, then per-robot cover for robots working at a site. */
export function Contracts() {
  const { model } = useDash();
  return (
    <>
      {model.real ? <ContractList /> : null}
      {model.ROBOTS.length ? <RobotCover /> : <EmptyFleet />}
    </>
  );
}

function RobotCover() {
  const { model, q, openDrawer } = useDash();
  const t = useCsvTable();
  const NOW = model.NOW, rs = q.scope(), X = rs.map((r) => ({ id: r.id, r, s: q.cst(r) })), n = (k) => X.filter((x) => x.s.k === k).length;
  const cov = X.filter((x) => x.s.k === 'active' || x.s.k === 'soon'), KS = ['active', 'soon', 'expired', 'none'], KL = ['Active', 'Expiring soon', 'Expired', 'Not covered'];
  const bar = (x) => {
    if (!x.r.amc) return <span className="gnone">No contract on record</span>;
    const a = Math.max(0, (((x.r.amc.start - NOW) / DAY + 365) / 730) * 100), b = Math.min(100, (((x.r.amc.end - NOW) / DAY + 365) / 730) * 100);
    return <i className={`gb ${x.r.amc.type} ${x.s.k}`} style={{ left: a.toFixed(1) + '%', width: Math.max(0, b - a).toFixed(1) + '%' }}>{x.r.amc.type}</i>;
  };
  return (
    <>
      <Stats>
        <Stat label="Robots under contract" value={`${cov.length}/${rs.length}`} sub="AMC or CMC in force" />
        <Stat label="AMC" value={cov.filter((x) => x.r.amc.type === 'AMC').length} sub="Annual Maintenance Contract" />
        <Stat label="CMC" value={cov.filter((x) => x.r.amc.type === 'CMC').length} sub="Comprehensive Maintenance Contract" />
        <Stat label="Expiring within 60 days" value={n('soon')} sub={`${n('expired')} expired · ${n('none')} not covered`} />
      </Stats>
      <Card title="Contract validity timeline" sub="Each bar runs from start to expiry · the red line is today · click a robot">
        <div className="gantt">
          <div className="ghead"><span /><div><em>12 months ago</em><em>Today</em><em>In 12 months</em></div></div>
          {X.map((x) => <button key={x.r.id} className="grow" onClick={() => openDrawer('contract', x.r.id)}><span>{x.r.name}</span><div className="gt">{bar(x)}</div></button>)}
        </div>
        <div className="legend">
          <span><i style={{ background: '#002A64', borderRadius: 2 }} />AMC</span><span><i style={{ background: '#00A8CC', borderRadius: 2 }} />CMC</span>
          <span><i style={{ background: '#fff', border: '2px solid var(--warn)', borderRadius: 2 }} />Expiring within 60 days</span><span><i style={{ background: '#B9C3D1', borderRadius: 2 }} />Expired</span>
        </div>
      </Card>
      <div className="grid g2">
        <Card title="Coverage status" sub="Click a segment to list the robots">
          <ChartBox type="doughnut" labels={KL} datasets={[{ data: KS.map(n), backgroundColor: [C.ok, C.warn, C.bad, C.off], borderWidth: 3, borderColor: '#fff', hoverOffset: 10, borderRadius: 6 }]}
            opts={{ click: (i) => openDrawer('cstat', KS[i]) }} />
        </Card>
        <Card title="Upcoming expiries" sub="Soonest first"><Rows scroll style={{ maxHeight: 250 }}><ExpiryRows rs={rs} /></Rows></Card>
      </div>
      <Card title="Contract register" sub="AMC and CMC details per robot" extra={t.csv}>
        <DataTable tableRef={t.ref} rows={X} onRow={(x) => () => openDrawer('contract', x.r.id)} cols={[
          { h: 'Robot', f: (x) => <b>{x.r.name}</b> }, { h: 'Site', f: (x) => model.SB[x.r.site].name }, { h: 'Type', f: (x) => (x.r.amc ? x.r.amc.type : '–') },
          { h: 'Contract no.', f: (x) => (x.r.amc ? <Mono>{x.r.amc.no}</Mono> : '–') }, { h: 'Valid from', f: (x) => (x.r.amc ? fmtD(x.r.amc.start) : '–') },
          { h: 'Valid until', f: (x) => (x.r.amc ? fmtD(x.r.amc.end) : '–') }, { h: 'Days left', n: 1, f: (x) => (x.s.d == null ? '–' : x.s.d) },
          { h: 'PM visits', n: 1, f: (x) => (x.r.amc ? `${x.r.amc.done}/${x.r.amc.visits}` : '–') }, { h: 'Status', f: (x) => <Pill s={x.s.c}>{x.s.l}</Pill> }]} />
      </Card>
    </>
  );
}
