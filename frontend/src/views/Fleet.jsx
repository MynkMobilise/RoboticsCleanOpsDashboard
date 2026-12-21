import { ROBOT_STATUSES, STL } from '../domain/constants.js';
import { hm } from '../domain/format.js';
import { useDash } from '../state/DashboardContext.jsx';
import { Bat, Card, Mono, Pill, Tabs } from '../components/ui.jsx';
import { useCsvTable } from '../components/DataTable.jsx';

export function Fleet() {
  const { model, S, set, q, openDrawer } = useDash();
  const rs = q.scope();
  const list = rs.filter((r) => S.fleetF === 'all' || r.status === S.fleetF);
  const t = useCsvTable();
  return (
    <Card title="Robot fleet" sub="Live state of every robot in the selection · click a row for details" extra={t.csv}>
      <Tabs value={S.fleetF} onChange={(id) => set({ fleetF: id })}
        items={['all', ...ROBOT_STATUSES].map((s) => ({ id: s, label: s === 'all' ? 'All' : STL[s], count: s === 'all' ? rs.length : rs.filter((r) => r.status === s).length }))} />
      <div className="tw">
        <table ref={t.ref}>
          <thead><tr><th>Robot</th><th>Robot ID</th><th>Status</th><th>Site</th><th>Location</th><th>Battery</th><th>Active task</th><th className="n">Tasks today</th><th>Last seen</th></tr></thead>
          <tbody>
            {list.length ? list.map((r) => (
              <tr key={r.id} data-act="" tabIndex={0} onClick={() => openDrawer('robot', r.id)} onKeyDown={(e) => e.key === 'Enter' && openDrawer('robot', r.id)}>
                <td><span className="tdr"><img src="/img/c40-face.jpg" alt="" /><b>{r.name}</b></span></td>
                <td><Mono>{r.id}</Mono></td>
                <td><Pill s={r.status} /></td>
                <td>{model.SB[r.site].name}</td>
                <td>{q.locS(r)}</td>
                <td><Bat b={r.battery} /></td>
                <td>{r.task ? `${r.task.mode} · ${Math.round(r.progress * 100)}%` : '–'}</td>
                <td className="n">{r.doneToday}</td>
                <td>{hm(r.status === 'offline' ? r.lastSeen : new Date())}</td>
              </tr>
            )) : <tr><td colSpan={9} className="empty">No robots match this filter</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
