// App-wide state: the fleet model, the live feed, filters, the drill-down drawer and toasts.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadFleet, refreshLive } from '../api/client.js';
import { makeSelectors } from '../domain/metrics.js';

const Ctx = createContext(null);
const LIVE_MS = 2000;

const INITIAL = {
  site: 'ALL', robot: 'ALL', range: 7, live: true,
  sel: null, // robot selected on the live map
  mapSite: null, mapFloor: null, ovFloor: null, covFloor: null, fleetF: 'all',
};

export function DashboardProvider({ children }) {
  const [model, setModel] = useState(null);
  const [error, setError] = useState(null);
  const [tick, setTick] = useState(0); // bumps on every live update so views re-render
  const [S, setS] = useState(INITIAL);
  const [drawer, setDrawer] = useState(null); // [type, id]
  const [navOpen, setNavOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState(null);
  const toastT = useRef();
  const navigate = useNavigate();

  useEffect(() => { loadFleet().then(setModel, (e) => setError(e.message)); }, []);
  /** Reloads sites and robots after the tenant admin changes them, dropping filters that point at robots or sites now gone. */
  const reload = useCallback(async () => {
    try {
      const m = await loadFleet();
      setModel(m);
      setS((s) => ({
        ...s,
        ...(s.site !== 'ALL' && !m.SB[s.site] ? { site: 'ALL', robot: 'ALL' } : {}),
        ...(s.robot !== 'ALL' && !m.RB[s.robot] ? { robot: 'ALL' } : {}),
        ...(s.sel && !m.RB[s.sel] ? { sel: null } : {}),
        ...(s.mapSite && !m.SB[s.mapSite] ? { mapSite: null, mapFloor: null } : {}),
        ovFloor: null, covFloor: null,
      }));
      setDrawer(null);
    } catch (e) { console.warn('Fleet reload failed', e); }
  }, []);

  const reloadRef = useRef();
  const liveRef = useRef(S.live);
  liveRef.current = S.live;
  useEffect(() => {
    if (!model) return undefined;
    let busy = false;
    const id = setInterval(async () => {
      if (liveRef.current && !busy) {
        busy = true;
        try { if ((await refreshLive(model)) === 'reload') await reloadRef.current(); } catch (e) { console.warn('Live update failed', e); }
        busy = false;
      }
      setTick((t) => t + 1);
    }, LIVE_MS);
    return () => clearInterval(id);
  }, [model]);

  reloadRef.current = reload;
  const set = useCallback((patch) => setS((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })), []);
  const toast = useCallback((msg) => {
    setToastMsg(msg);
    clearTimeout(toastT.current);
    toastT.current = setTimeout(() => setToastMsg(null), 1800);
  }, []);
  const openDrawer = useCallback((type, id) => setDrawer([type, id]), []);
  const closeDrawer = useCallback(() => { setDrawer(null); setNavOpen(false); }, []);
  const go = useCallback((view) => { setDrawer(null); setNavOpen(false); navigate('/' + view); document.querySelector('#main')?.scrollTo(0, 0); }, [navigate]);

  const actions = useMemo(() => {
    if (!model) return {};
    const { RB, FB } = model;
    /** Select a robot and show it on the live map. */
    const pick = (id) => {
      const r = RB[id];
      set((s) => ({ sel: id, mapSite: r.site, mapFloor: r.floor.key, ...(s.site !== 'ALL' && s.site !== r.site ? { site: 'ALL', robot: 'ALL' } : {}) }));
      go('live-map');
    };
    return {
      pick,
      track: (id) => { closeDrawer(); pick(id); },
      only: (id) => { set({ site: RB[id].site, robot: id }); closeDrawer(); },
      setSite: (id) => { set({ site: id, robot: 'ALL' }); go('overview'); },
      showFloor: (key) => {
        const f = FB[key];
        set((s) => ({ mapSite: f.site, mapFloor: key, robot: 'ALL', ...(s.site !== 'ALL' && s.site !== f.site ? { site: 'ALL' } : {}) }));
        go('live-map');
      },
    };
  }, [model, set, go, closeDrawer]);

  useEffect(() => {
    document.body.classList.toggle('dopen', !!drawer);
    document.body.classList.toggle('navopen', navOpen);
  }, [drawer, navOpen]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') closeDrawer(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [closeDrawer]);

  const q = useMemo(() => (model ? makeSelectors(model, S) : null), [model, S, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = { model, error, reload, tick, S, set, q, drawer, openDrawer, closeDrawer, go, navOpen, setNavOpen, toast, toastMsg, ...actions };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useDash = () => useContext(Ctx);
