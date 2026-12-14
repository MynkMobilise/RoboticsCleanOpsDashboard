// Shared rows and badges for component, water tank and contract data.

import { CB } from '../domain/constants.js';
import { fmtD } from '../domain/format.js';
import { compInfo, SCL, SLV } from '../domain/metrics.js';
import { useDash } from '../state/DashboardContext.jsx';
import { Photo } from './Photo.jsx';
import { Icon, KV, Note, Pill } from './ui.jsx';

export const CompPill = ({ i }) => <Pill s={SCL[i.st]}>{i.lab}</Pill>;
export const CompBar = ({ i }) => <span className="bar w"><i className={SLV[i.st]} style={{ width: Math.max(3, i.pct) + '%' }} /></span>;

/** A component row. showC: list by part (with photo) instead of by robot. */
export function CompRow({ r, c, i, showC }) {
  const { openDrawer } = useDash();
  return (
    <button className="row" onClick={() => openDrawer('comp', `${r.id}|${c.k}`)}>
      {showC ? <Photo k={c.k} cls="thumb" upload={false} /> : <span className={`av st-${r.status}`}><img src="/img/c40-face.jpg" alt="" /></span>}
      <span className="rn"><b>{showC ? c.n : r.name}</b><small>{showC ? r.name + ' · ' : ''}{i.txt}{i.cl.od ? ' · cleaning overdue' : ''}</small></span>
      <CompPill i={i} />
    </button>
  );
}

export function FreshWaterRows({ rs }) {
  const { openDrawer } = useDash();
  return [...rs].sort((a, b) => a.cleanW - b.cleanW).map((r) => {
    const i = compInfo(r, CB.fresh);
    return (
      <button key={r.id} className="row" onClick={() => openDrawer('comp', `${r.id}|fresh`)}>
        <span className={`av st-${SCL[i.st]}`}><Icon n="drop" /></span>
        <span className="rn"><b>{r.name}</b><small>{i.txt}</small></span>
        <span className="bat"><CompBarSmall i={i} />{i.pct}%</span>
      </button>
    );
  });
}
const CompBarSmall = ({ i }) => <span className="bar"><i className={SLV[i.st]} style={{ width: Math.max(3, i.pct) + '%' }} /></span>;
export { CompBarSmall };

export function ExpiryRows({ rs }) {
  const { q, openDrawer } = useDash();
  const rows = rs.map((r) => ({ r, s: q.cst(r) })).sort((a, b) => (a.s.d == null ? -9999 : a.s.d) - (b.s.d == null ? -9999 : b.s.d));
  if (!rows.length) return <Note>None.</Note>;
  return rows.map((x) => (
    <button key={x.r.id} className="row" onClick={() => openDrawer('contract', x.r.id)}>
      <time>{x.s.d == null ? '–' : x.s.d < 0 ? 'Over' : x.s.d + ' d'}</time>
      <span className="rn"><b>{x.r.name}</b><small>{x.r.amc ? `${x.r.amc.type} · valid until ${fmtD(x.r.amc.end)}` : 'No contract on record'}</small></span>
      <Pill s={x.s.c}>{x.s.l}</Pill>
    </button>
  ));
}

export function ContractMini({ r }) {
  const { q, openDrawer } = useDash();
  const a = r.amc, s = q.cst(r);
  return (
    <>
      {a ? (
        <>
          <div className="acts" style={{ marginBottom: 10 }}><Pill s={s.c}>{s.l}</Pill></div>
          <KV items={[['Type', a.type], ['Contract no.', <code key="c">{a.no}</code>], ['Valid until', fmtD(a.end)], [s.d < 0 ? 'Expired' : 'Days left', Math.abs(s.d) + ' days' + (s.d < 0 ? ' ago' : '')]]} />
        </>
      ) : <Note>No AMC or CMC on record for this robot.</Note>}
      <div className="acts" style={{ marginTop: 10 }}><button className="btn" onClick={() => openDrawer('contract', r.id)}>Contract details</button></div>
    </>
  );
}
