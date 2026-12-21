// Download the stored telemetry as CSV for any date range up to a year (GET /api/tenant/reports/*.csv).
// The report pages cover the last 30 days on screen; this is for longer periods and for spreadsheets.

import { useState } from 'react';
import { apiMode } from '../../api/client.js';
import { useDash } from '../../state/DashboardContext.jsx';
import { Card, Note } from '../../components/ui.jsx';

const BASE = import.meta.env.VITE_API_BASE || '/api';
const day = (offset) => new Date(Date.now() + offset * 864e5).toLocaleDateString('en-CA');
const FILES = [
  ['daily', 'Daily robot statistics', 'One row per robot per day: tasks scheduled, completed, stopped and missed, area cleaned, hours cleaning, charging, idle, in fault and offline, utilization, battery, water and disconnects.'],
  ['tasks', 'Cleaning tasks', 'Every work order: robot, site, zone, mode, scheduled, start and end times, status, reason it stopped and area cleaned.'],
  ['faults', 'Faults and downtime', 'Every fault: robot, site, code, description, zone, when it started and was resolved, and minutes of downtime.'],
];

export function DataExport() {
  const { model, S } = useDash();
  // start from the dashboard's own Site and Robot filters
  const [f, setF] = useState(() => ({ from: day(-29), to: day(0), site: S.site !== 'ALL' ? String(model.SB[S.site]?.dbId || '') : '', robot: S.robot !== 'ALL' ? String(model.RB[S.robot]?.dbId || '') : '' }));
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value, ...(k === 'site' ? { robot: '' } : {}) }));
  const siteOf = Object.fromEntries(model.SITES.map((s) => [s.id, s.dbId]));
  const robots = model.ROBOTS.filter((r) => r.dbId && (!f.site || String(siteOf[r.site]) === f.site));
  const bad = !f.from || !f.to || f.to < f.from ? 'The end date is before the start date.' : (new Date(f.to) - new Date(f.from)) / 864e5 > 366 ? 'Choose at most one year.' : '';
  const qs = new URLSearchParams({ from: f.from, to: f.to, ...(f.site ? { site: f.site } : {}), ...(f.robot ? { robot: f.robot } : {}) });
  const live = apiMode === 'http';
  return (
    <Card title="Download data" sub="CSV files that open in Excel or Google Sheets. Times are in India Standard Time.">
      <div className="exfilters">
        <label htmlFor="ex-from">From<input id="ex-from" type="date" value={f.from} max={f.to} onChange={set('from')} /></label>
        <label htmlFor="ex-to">To<input id="ex-to" type="date" value={f.to} min={f.from} max={day(0)} onChange={set('to')} /></label>
        <label htmlFor="ex-site">Site
          <select id="ex-site" value={f.site} onChange={set('site')}>
            <option value="">All sites</option>
            {model.SITES.filter((s) => s.dbId).map((s) => <option key={s.id} value={s.dbId}>{s.name}</option>)}
          </select>
        </label>
        <label htmlFor="ex-robot">Robot
          <select id="ex-robot" value={f.robot} onChange={set('robot')}>
            <option value="">All robots</option>
            {robots.map((r) => <option key={r.id} value={r.dbId}>{r.name}</option>)}
          </select>
        </label>
      </div>
      {bad && <p className="auth-err" role="alert">{bad}</p>}
      {!live && <Note>Downloads come from the server. In sample mode use “Download CSV” on each report instead.</Note>}
      <div className="exgrid">
        {FILES.map(([k, title, text]) => (
          <div key={k} className="excard">
            <b>{title}</b>
            <p>{text}</p>
            {live && !bad
              ? <a className="btn pri" href={`${BASE}/tenant/reports/${k}.csv?${qs}`} download>Download CSV</a>
              : <button className="btn pri" disabled>Download CSV</button>}
          </div>
        ))}
      </div>
    </Card>
  );
}
