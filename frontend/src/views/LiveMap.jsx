import { hm } from '../domain/format.js';
import { useDash } from '../state/DashboardContext.jsx';
import { FloorMap } from '../components/FloorMap.jsx';
import { Bat, Card, KV, Mono, Note, Pill, Prog, RobotRow, Rows, StatusLegend, Tabs } from '../components/ui.jsx';

function Selected() {
  const { model, S } = useDash();
  const r = model.RB[S.sel];
  if (!r) return <Note>Select a robot on the map or in the list to see its building, floor, zone, position and active task.</Note>;
  const t = r.task;
  return (
    <>
      <div className="selrow">
        <span className="rshow"><img src="/img/c40-angle.jpg" alt="Keenon C40 robot, three-quarter view" /></span>
        <KV items={[
          ['Robot name', r.name], ['Robot ID', <code key="i">{r.id}</code>], ['Status', <Pill key="p" s={r.status} />],
          ['Building', r.floor.building], ['Floor', r.floor.label], ['Cleaning zone', `${r.zone.name} (${r.zone.id.split('-').pop()})`],
          ['positionX', r.x.toFixed(2) + ' m'], ['positionY', r.y.toFixed(2) + ' m'], ['Battery', <Bat key="b" b={r.battery} />],
          ['Active task', t ? t.id + ' · ' + t.mode : 'None'], ['Started', t ? hm(t.sched) : '–'],
          ['Est. finish', t && r.status === 'cleaning' ? hm(new Date(Date.now() + (1 - r.progress) * t.dur * 60000)) : '–'],
        ]} />
      </div>
      {t ? <Prog pct={Math.round(r.progress * 100)}>{Math.round(r.progress * 100)}% of {r.zone.area} m²</Prog> : null}
    </>
  );
}

export function LiveMap() {
  const { model, S, set, openDrawer } = useDash();
  const { SITES, SB, FB, RB, ROBOTS } = model;
  // Resolve which site and floor to show from the filters and the last selection.
  let siteId = S.mapSite || SITES[0].id, floorKey = S.mapFloor;
  if (S.site !== 'ALL') siteId = S.site;
  if (S.robot !== 'ALL') { siteId = RB[S.robot].site; floorKey = RB[S.robot].floor.key; }
  const s = SB[siteId];
  if (!FB[floorKey] || FB[floorKey].site !== s.id) floorKey = (s.floors.find((f) => ROBOTS.some((r) => r.floor === f && r.status === 'cleaning')) || s.floors[0]).key;
  const f = FB[floorKey];
  const cnt = (x) => ROBOTS.filter((r) => r.floor === x).length;

  return (
    <>
      <div className="grid g21">
        <Card title={`${s.name} · ${f.building} · ${f.label}`} sub={<>Map ID <Mono>{f.mapId}</Mono> · positions refresh every 2 seconds</>}>
          {S.site === 'ALL' && S.robot === 'ALL'
            ? <Tabs label="Site" value={s.id} onChange={(id) => set({ mapSite: id, mapFloor: null })} items={SITES.map((x) => ({ id: x.id, label: x.name }))} />
            : null}
          <Tabs label="Building and floor" value={f.key} onChange={(id) => set({ mapSite: s.id, mapFloor: id })}
            items={s.floors.map((x) => ({ id: x.key, label: `${x.building} · ${x.label}`, count: cnt(x) }))} />
          <FloorMap f={f} pick />
          <StatusLegend />
        </Card>
        <Card title="Robots at this site" sub="Click to locate on the map">
          <Rows scroll style={{ maxHeight: 520 }}>
            {ROBOTS.filter((r) => r.site === s.id && (S.robot === 'ALL' || r.id === S.robot)).map((r) => <RobotRow key={r.id} r={r} act="pick" />)}
          </Rows>
        </Card>
      </div>
      <Card title="Selected robot" sub="Live location and active task"
        extra={S.sel ? <button className="btn pri" onClick={() => openDrawer('robot', S.sel)}>Full robot details</button> : null}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}><Selected /></div>
      </Card>
    </>
  );
}
