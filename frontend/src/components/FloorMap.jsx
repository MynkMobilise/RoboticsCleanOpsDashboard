// SVG floor map: zones, charging dock, robot markers with cleaning trails,
// or (cov mode) a zone coverage heat map.

import { covColor } from '../domain/metrics.js';
import { trailPts } from '../domain/geometry.js';
import { useDash } from '../state/DashboardContext.jsx';

/**
 * f: floor. Options: pick (clicking a robot selects it on the live map),
 * all (show every robot, ignoring the robot filter), hl (zone id to highlight), cov (coverage mode).
 */
export function FloorMap({ f, pick, all, hl, cov }) {
  const { model, S, q, openDrawer, pick: pickRobot } = useDash();
  const rs = model.ROBOTS.filter((r) => r.floor === f && (S.robot === 'ALL' || r.id === S.robot || all));
  const cleaningZones = new Set(model.ROBOTS.filter((r) => r.status === 'cleaning').map((r) => r.zone.id));
  return (
    <div className="mapwrap">
      <svg className="map" viewBox="0 0 60 36" role="img" aria-label={`Floor map of ${f.building} ${f.label}`}>
        <rect className="shell" x=".5" y=".5" width="59" height="35" rx="1.2" />
        {f.zones.map((z) => {
          const st = cov ? q.zoneStat(z) : null;
          const cls = 'zone' + (hl === z.id ? ' hl' : '') + (!cov && cleaningZones.has(z.id) ? ' on' : '');
          return (
            <g key={z.id} className={cls} onClick={() => openDrawer('zone', z.id)}>
              <rect x={z.x} y={z.y} width={z.w} height={z.h} rx=".6" style={st ? { fill: covColor(st.cov) } : undefined} />
              <text x={z.x + 0.9} y={z.y + 2}>{z.name}</text>
              {st
                ? <text className="cv" x={z.x + 0.9} y={z.y + 5}>{st.cov}%</text>
                : <text className="zid" x={z.x + 0.9} y={z.y + 3.5}>{z.id.split('-').pop()} · {z.area} m²</text>}
            </g>
          );
        })}
        <g className="dock" transform={`translate(${f.dock.x + 2.4},${f.dock.y})`}>
          <rect x="-1" y="-1.7" width="2" height="3.4" rx=".3" /><text y=".35">DOCK</text>
        </g>
        {!cov && rs.map((r) => <polyline key={'t' + r.id} className="trail" points={r.status === 'cleaning' ? trailPts(r.zone, r.progress) : ''} />)}
        {!cov && rs.map((r) => (
          <g key={r.id} className={`rb st-${r.status}${S.sel === r.id ? ' sel' : ''}`} style={{ transform: `translate(${r.x.toFixed(2)}px,${r.y.toFixed(2)}px)` }}
            onClick={(e) => { e.stopPropagation(); pick ? pickRobot(r.id) : openDrawer('robot', r.id); }}>
            <path className="sweep" d="M0 0L3.7-1.6A4 4 0 0 1 3.7 1.6Z" />
            <circle className="pulse" r="2.4" /><circle className="halo" r="1.6" /><circle className="dot" r=".95" />
            <text y="-2">{r.name.slice(4)}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export const CoverageLegend = () => (
  <div className="legend">
    <span><i style={{ background: 'rgba(25,211,243,.62)', borderRadius: 2 }} />95%+</span>
    <span><i style={{ background: 'rgba(25,211,243,.28)', borderRadius: 2 }} />85–94%</span>
    <span><i style={{ background: 'rgba(255,181,71,.42)', borderRadius: 2 }} />75–84%</span>
    <span><i style={{ background: 'rgba(255,92,108,.48)', borderRadius: 2 }} />Below 75%</span>
  </div>
);
