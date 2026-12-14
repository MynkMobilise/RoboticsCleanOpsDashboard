import { C } from '../domain/constants.js';
import { fmt } from '../domain/format.js';
import { useDash } from '../state/DashboardContext.jsx';
import { ChartBox } from '../components/ChartBox.jsx';
import { DataTable, useCsvTable } from '../components/DataTable.jsx';
import { Card, CountUp, Icon } from '../components/ui.jsx';

export function Sites() {
  const { model, S, q, openDrawer } = useDash();
  const t = useCsvTable();
  const rows = model.SITES.map((s) => {
    const rs = model.ROBOTS.filter((r) => r.site === s.id), a = q.A(rs);
    return { id: s.id, s, rs, a, nf: q.faultsIn(rs).length, act: rs.filter((r) => !['offline', 'fault'].includes(r.status)).length };
  });
  const L = rows.map((x) => x.s.name.split(' ')[0]), cl = (i) => openDrawer('site', rows[i].s.id);
  return (
    <>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))' }}>
        {rows.map((x) => (
          <button key={x.s.id} className="sitec" onClick={() => openDrawer('site', x.s.id)}>
            <h3><Icon n="building" />{x.s.name}</h3>
            <small style={{ color: 'var(--muted)' }}>{x.rs.length} robots · {x.s.buildings.length} building{x.s.buildings.length > 1 ? 's' : ''} · {x.s.floors.length} floors</small>
            <div className="m">
              <div><span>Active now</span><b>{x.act}/{x.rs.length}</b></div>
              <div><span>Utilization</span><b><CountUp value={fmt(x.a.util) + '%'} /></b></div>
              <div><span>Completion</span><b><CountUp value={fmt(x.a.compRate) + '%'} /></b></div>
              <div><span>Area cleaned</span><b><CountUp value={fmt(x.a.area) + ' m²'} /></b></div>
            </div>
          </button>
        ))}
      </div>
      <div className="grid g2">
        <Card title="Utilization, completion and uptime by site" sub={q.rangeL() + ' · click a site'}>
          <ChartBox type="bar" labels={L} opts={{ click: cl, max: 100, tall: 1 }} datasets={[
            { label: 'Utilization %', data: rows.map((x) => +x.a.util.toFixed(1)), backgroundColor: C.cyan },
            { label: 'Completion %', data: rows.map((x) => +x.a.compRate.toFixed(1)), backgroundColor: C.navy },
            { label: 'Uptime %', data: rows.map((x) => +x.a.uptime.toFixed(1)), backgroundColor: C.sky }]} />
        </Card>
        <Card title="Area cleaned per robot per day" sub={q.rangeL() + ' · m², normalised for fleet size'}>
          <ChartBox type="bar" labels={L} opts={{ click: cl, tall: 1 }} datasets={[{ label: 'm² per robot per day', data: rows.map((x) => Math.round(x.a.area / x.rs.length / S.range)), backgroundColor: C.blue }]} />
        </Card>
      </div>
      <Card title="Site-wise comparison" sub={q.rangeL()} extra={t.csv}>
        <DataTable tableRef={t.ref} rows={rows} onRow={(x) => () => openDrawer('site', x.s.id)} cols={[
          { h: 'Site', f: (x) => <b>{x.s.name}</b> }, { h: 'Robots', n: 1, f: (x) => x.rs.length }, { h: 'Active now', n: 1, f: (x) => x.act },
          { h: 'Utilization', n: 1, f: (x) => fmt(x.a.util, 1) + '%' }, { h: 'Area m²', n: 1, f: (x) => fmt(x.a.area) }, { h: 'm²/h', n: 1, f: (x) => fmt(x.a.prod) },
          { h: 'Completion', n: 1, f: (x) => fmt(x.a.compRate, 1) + '%' }, { h: 'Uptime', n: 1, f: (x) => fmt(x.a.uptime, 1) + '%' }, { h: 'Faults', n: 1, f: (x) => x.nf }]} />
      </Card>
    </>
  );
}
