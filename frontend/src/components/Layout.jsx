// App shell: side navigation, top bar with filters and the live clock, drawer and toast.

import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { NAV, RANGES, VIEWS } from '../domain/constants.js';
import { hms } from '../domain/format.js';
import { useDash } from '../state/DashboardContext.jsx';
import { apiMode } from '../api/client.js';
import { Drawer } from '../drawer/Drawer.jsx';
import { Fx } from './Fx.jsx';
import { Icon } from './ui.jsx';
import { useAuth } from '../auth/AuthContext.jsx';

export function WhoAmI() {
  const { session, logout } = useAuth();
  const initials = session.user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="whoami">
      <span className="av">{initials}</span>
      <Link className="who" to={session.role === 'superadmin' ? '/admin/profile' : '/profile'} title={`${session.user.email} · My profile`}>
        <b>{session.user.name}</b><small>{session.role === 'superadmin' ? 'Super admin' : session.tenant.name}</small>
      </Link>
      <button onClick={logout} title="Sign out" aria-label="Sign out">
        <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></svg>
      </button>
    </div>
  );
}

function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(id); }, []);
  return <span>{hms(now)}</span>;
}

export function Layout() {
  const { model, S, set, setNavOpen, closeDrawer, toastMsg } = useDash();
  const { session } = useAuth();
  const { pathname } = useLocation();
  const view = VIEWS[pathname.slice(1)] || VIEWS.overview;
  useEffect(() => { document.title = `${view.title} · Robot Fleet Command`; }, [view]);

  return (
    <>
      <Fx />
      <div className="app">
        <aside className="side" id="side">
          <div className="logo"><img src="/img/mobilise-logo.png" alt="Mobilise" /></div>
          <div className="prod">Robot Fleet Command<small>Keenon KLEENBOT C40</small></div>
          <nav>
            {session.role === 'superadmin' && (
              <>
                <h4>Super admin</h4>
                <NavLink to="/admin/tenants" className="nav"><Icon n="users" /><span>Tenants &amp; users</span></NavLink>
              </>
            )}
            {NAV.map(([group, items]) => (
              <div key={group} style={{ display: 'contents' }}>
                <h4>{group}</h4>
                {items.filter(([, , , , o]) => !o?.adminOnly || session.user.role === 'TENANT_ADMIN').map(([id, title, , icon]) => (
                  <NavLink key={id} to={'/' + id} className={({ isActive }) => 'nav' + (isActive ? ' on' : '')} onClick={() => setNavOpen(false)}>
                    <Icon n={icon} /><span>{title}</span>
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
          <footer>
            <b><i />Telemetry link {S.live ? 'active' : 'paused'}</b>
            {model.real
              ? <>Your robots · view-only<br />{model.simulated ? 'Live status is simulated until Keenon is connected' : 'Live from the Keenon cloud'}</>
              : apiMode === 'mock' ? <>Sample data · view-only<br />Live feed is simulated in the browser</> : <>Connected to CleanOps API · view-only</>}
            <WhoAmI />
          </footer>
        </aside>
        <main className="main" id="main">
          <div className="top">
            <button className="menu" onClick={() => setNavOpen((o) => !o)} aria-label="Open menu">☰</button>
            <div className="ttl">
              <h1>{view.title}</h1>
              <p>{view.sub} · {S.site === 'ALL' ? 'All sites' : model.SB[S.site].name}{S.robot !== 'ALL' ? ' · ' + model.RB[S.robot].name : ''}</p>
            </div>
            <label className="fld" htmlFor="fsite">Site
              <select id="fsite" value={S.site} onChange={(e) => set({ site: e.target.value, robot: 'ALL', sel: null })}>
                <option value="ALL">All sites ({model.ROBOTS.length} robots)</option>
                {model.SITES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="fld" htmlFor="frobot">Robot
              <select id="frobot" value={S.robot} onChange={(e) => set({ robot: e.target.value, ...(e.target.value !== 'ALL' ? { sel: e.target.value } : {}) })}>
                <option value="ALL">All robots</option>
                {model.ROBOTS.filter((r) => S.site === 'ALL' || r.site === S.site).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <div className="seg" role="group" aria-label="Period">
              {RANGES.map((r) => <button key={r.id} className={S.range === r.id ? 'on' : ''} onClick={() => set({ range: r.id })}>{r.label}</button>)}
            </div>
            <button className={'livebtn' + (S.live ? '' : ' off')} onClick={() => set({ live: !S.live })} title={S.live ? 'Pause live updates' : 'Resume live updates'}>
              <i /><span>{S.live ? 'Live' : 'Paused'}</span> · <Clock />
            </button>
            {model.real && model.simulated ? <span className="sample" title="Your sites, robots and contracts are real. Status, positions, tasks and history are simulated until the Keenon feed is connected.">Simulated telemetry</span>
              : model.real ? null
              : model.sample ? <span className="sample">Sample data</span> : null}
          </div>
          <div className="view" key={view.id}><Outlet /></div>
        </main>
      </div>
      <div className="scrim" onClick={closeDrawer} />
      <Drawer />
      <div className={'toast' + (toastMsg ? ' on' : '')} role="status">{toastMsg}</div>
    </>
  );
}
