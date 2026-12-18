// Small presentational building blocks shared by every page.

import { useEffect, useRef, useState } from 'react';
import { STL } from '../domain/constants.js';
import { lvl } from '../domain/format.js';
import { useDash } from '../state/DashboardContext.jsx';

const ICONS = {
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', radar: 'M12 21a9 9 0 1 1 9-9M12 16a4 4 0 1 1 4-4M12 12l7-7M12 12v.01',
  robot: 'M9 3h6M12 3v3M6 6h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM9 11v2M15 11v2M2 11v3M22 11v3M8 21h8',
  building: 'M4 21V5l8-2v18M12 9l8 2v10M3 21h18M7 8h2M7 12h2M7 16h2M15 14h2M15 17h2', gauge: 'M4 17a8 8 0 1 1 16 0M12 17l4-6M3 20h18',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  check: 'M4 6h10M4 12h7M4 18h7M14 15l3 3 5-6', battery: 'M3 8h15a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3zM21 11v2M6 11v2M9 11v2M12 11v2',
  wifi: 'M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 19.5v.01', alert: 'M12 3l10 17H2zM12 10v4M12 17v.01',
  layers: 'M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5', medal: 'M8 3l4 6 4-6M12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 13v4',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h3M13 14h3M8 17h3', plug: 'M8 3v5M16 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  power: 'M12 3v8M6.3 6.3a8 8 0 1 0 11.4 0', off: 'M3 3l18 18M8.5 8.6a5 5 0 0 0 6.9 6.9M12 3v5M17.7 6.3a8 8 0 0 1 1.5 9',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12v.01', pause: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM10 9v6M14 9v6',
  bolt: 'M13 2L5 13h6l-1 9 8-11h-6z', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  pin: 'M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', area: 'M4 4h16v16H4zM4 12h16M12 4v16',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  tool: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M18 14a6 6 0 0 1 4 7',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  plus: 'M12 5v14M5 12h14', back: 'M19 12H5M11 6l-6 6 6 6', pencil: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  drop: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
};

export const Icon = ({ n }) => (
  <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[n]} /></svg>
);

export const Ring = ({ v, label, color = '#00A8CC' }) => (
  <svg className="ring" viewBox="0 0 120 120" role="img" aria-label={`${label} ${v}`}>
    <circle className="rt" cx="60" cy="60" r="56" />
    <circle className="tr" cx="60" cy="60" r="46" />
    <circle className="ar" cx="60" cy="60" r="46" style={{ stroke: color, '--o': (289 * (1 - Math.min(100, v) / 100)).toFixed(1) }} />
    <text x="60" y="66">{v}</text>
    <text className="sm" x="60" y="84">{label}</text>
  </svg>
);

export const Pill = ({ s, children }) => <span className={`pill st-${s}`}>{children ?? STL[s]}</span>;

export const Bar = ({ pct, cls, wide }) => (
  <span className={'bar' + (wide ? ' w' : '')}><i className={cls} style={{ width: Math.max(2, pct) + '%' }} /></span>
);

export const Bat = ({ b }) => (
  <span className="bat"><Bar pct={b} cls={lvl(b)} />{Math.round(b)}%</span>
);

export const Prog = ({ pct, cls, children, style }) => (
  <div className="prog" style={style}><span className="bar"><i className={cls} style={{ width: pct + '%' }} /></span><b>{children ?? pct + '%'}</b></div>
);

export function Card({ title, sub, extra, children, id }) {
  return (
    <section className="card" id={id}>
      <header>
        <div><h3>{title}</h3>{sub ? <p>{sub}</p> : null}</div>
        {extra}
      </header>
      {children}
    </section>
  );
}

/** Animated number: counts up from 0 when first shown, then tracks live values. */
export function CountUp({ value }) {
  const text = String(value);
  const [shown, setShown] = useState(text);
  const started = useRef(false);
  useEffect(() => {
    if (started.current || matchMedia('(prefers-reduced-motion:reduce)').matches) { setShown(text); return undefined; }
    started.current = true;
    const mm = text.match(/^([\d,]+(?:\.(\d+))?)(.*)$/);
    if (!mm) { setShown(text); return undefined; }
    const tgt = +mm[1].replace(/,/g, ''), dec = mm[2] ? mm[2].length : 0, suf = mm[3], t0 = performance.now();
    let raf;
    const f = (t) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 800)), e = 1 - Math.pow(1 - k, 3);
      setShown(Number(tgt * e).toLocaleString('en-IN', { maximumFractionDigits: dec, minimumFractionDigits: dec }) + suf);
      if (k < 1) raf = requestAnimationFrame(f); else setShown(text);
    };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  return shown;
}

export function Stat({ label, value, sub, onClick }) {
  const inner = <><span>{label}</span><b><CountUp value={value} /></b><small>{sub || ''}</small></>;
  return onClick ? <button className="stat" data-act onClick={onClick}>{inner}</button> : <div className="stat">{inner}</div>;
}

export const Stats = ({ children }) => <div className="stats">{children}</div>;

export function Tabs({ items, value, onChange, label }) {
  return (
    <div className="tabs" aria-label={label}>
      {items.map((t) => (
        <button key={t.id} className={'tab' + (t.id === value ? ' on' : '')} onClick={() => onChange(t.id)}>
          {t.label}{t.count != null ? <em>{t.count}</em> : null}
        </button>
      ))}
    </div>
  );
}

export const Note = ({ children }) => <p className="note">{children}</p>;

export const KV = ({ items }) => (
  <div className="kv">{items.filter(Boolean).map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
);

export const Mono = ({ children }) => <span className="mono">{children}</span>;

export const StatusLegend = () => (
  <div className="legend">
    {['cleaning', 'transit', 'idle', 'charging', 'fault', 'offline'].map((s) => <span key={s} className={`st-${s}`}><i />{STL[s]}</span>)}
    <span><i style={{ background: 'rgba(255,181,71,.25)', border: '1px solid var(--warn)', borderRadius: 2, boxShadow: 'none' }} />Charging dock</span>
  </div>
);

/** Robot list row. act='pick' selects on the live map instead of opening the drawer. */
export function RobotRow({ r, act = 'robot', long }) {
  const { S, q, openDrawer, pick } = useDash();
  const onClick = act === 'pick' ? () => pick(r.id) : () => openDrawer('robot', r.id);
  return (
    <button className={'row' + (act === 'pick' && S.sel === r.id ? ' sel' : '')} onClick={onClick}>
      <span className={`av st-${r.status}`}><img src="/img/c40-face.jpg" alt="" /></span>
      <span className="rn"><b>{r.name}</b><small>{(long ?? (S.site === 'ALL' && act !== 'pick')) ? q.loc(r) : q.locS(r)}</small></span>
      <Pill s={r.status} />
      <Bat b={r.battery} />
    </button>
  );
}

export function TaskRow({ t }) {
  const { model, openDrawer } = useDash();
  const hhmm = `${String(t.sched.getHours()).padStart(2, '0')}:${String(t.sched.getMinutes()).padStart(2, '0')}`;
  return (
    <button className="row" onClick={() => openDrawer('task', t.id)}>
      <time>{hhmm}</time>
      <span className="rn"><b>{t.zone.name} · {t.mode}</b><small>{model.RB[t.rid].name} · {t.zone.floor.building} · {t.zone.floor.label} · {t.dur} min</small></span>
      <Pill s={t.status} />
    </button>
  );
}

export function FaultRow({ f }) {
  const { model, q, openDrawer } = useDash();
  return (
    <button className="row" onClick={() => openDrawer('fault', f.id)}>
      <time>{q.day(f.day)}</time>
      <span className="rn"><b>{f.type}</b><small>{model.RB[f.rid].name} · {f.zone.name} · {f.dur} min</small></span>
      <Pill s={f.open ? 'open' : 'resolved'} />
    </button>
  );
}

export const Rows = ({ children, scroll, style, empty }) => {
  const list = Array.isArray(children) ? children.filter(Boolean) : children;
  const isEmpty = Array.isArray(list) && list.length === 0;
  return <div className={'rows' + (scroll ? ' scroll' : '')} style={style}>{isEmpty && empty ? <Note>{empty}</Note> : list}</div>;
};

export const Section = ({ h, children }) => <section><h4>{h}</h4>{children}</section>;
