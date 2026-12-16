// Shell for the super admin console: same navy sidebar as the dashboard, no fleet filters.
// Pages set their own heading with usePage(title, sub) and can call toast(msg).

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Fx } from '../components/Fx.jsx';
import { Icon } from '../components/ui.jsx';
import { WhoAmI } from '../components/Layout.jsx';
import { authMode } from '../auth/authApi.js';
import { MailBanner } from './MailStatus.jsx';

const Ctx = createContext(null);
export const useAdmin = () => useContext(Ctx);

/** Sets the top bar heading and the browser tab title for the current page. */
export function usePage(title, sub) {
  const { setHead } = useAdmin();
  useEffect(() => {
    setHead({ title, sub });
    document.title = `${title} · Super admin · Robot Fleet Command`;
  }, [title, sub, setHead]);
}

const NAV = [
  ['Platform', [['/admin/overview', 'Overview', 'gauge'], ['/admin/tenants', 'Tenants & users', 'users'], ['/admin/robots', 'Robot master', 'robot'], ['/admin/contracts', 'AMC / CMC contracts', 'calendar'], ['/admin/audit', 'Audit log', 'shield'], ['/admin/users', 'Super admins', 'users']]],
  ['Monitor', [['/overview', 'Fleet dashboard', 'grid']]],
];

export function AdminLayout() {
  const [head, setHead] = useState({ title: '', sub: '' });
  const [navOpen, setNavOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const timer = useRef(0);
  const toast = useCallback((m) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(''), 3200);
  }, []);
  useEffect(() => {
    document.body.classList.toggle('navopen', navOpen);
    return () => document.body.classList.remove('navopen');
  }, [navOpen]);

  return (
    <Ctx.Provider value={{ setHead, toast }}>
      <Fx />
      <div className="app">
        <aside className="side">
          <div className="logo"><img src="/img/mobilise-logo.png" alt="Mobilise" /></div>
          <div className="prod">Super admin console<small>Robot Fleet Command</small></div>
          <nav>
            {NAV.map(([group, items]) => (
              <div key={group} style={{ display: 'contents' }}>
                <h4>{group}</h4>
                {items.map(([to, title, icon]) => (
                  <NavLink key={to} to={to} className={({ isActive }) => 'nav' + (isActive ? ' on' : '')} onClick={() => setNavOpen(false)}>
                    <Icon n={icon} /><span>{title}</span>
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
          <footer>
            <b><i />Mobilise staff</b>
            {authMode === 'mock' ? <>Sample mode · data stays in this browser</> : <>Connected to CleanOps API</>}
            <WhoAmI />
          </footer>
        </aside>
        <main className="main">
          <div className="top">
            <button className="menu" onClick={() => setNavOpen((o) => !o)} aria-label="Open menu">☰</button>
            <div className="ttl"><h1>{head.title}</h1>{head.sub ? <p>{head.sub}</p> : null}</div>
            {authMode === 'mock' ? <span className="sample">Sample data</span> : null}
          </div>
          <div className="view adm"><MailBanner /><Outlet /></div>
        </main>
      </div>
      <div className="scrim" onClick={() => setNavOpen(false)} />
      <div className={'toast' + (msg ? ' on' : '')} role="status">{msg}</div>
    </Ctx.Provider>
  );
}
