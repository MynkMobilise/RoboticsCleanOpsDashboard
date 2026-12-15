import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.jsx';
import { DashboardProvider, useDash } from './state/DashboardContext.jsx';
import { RequireAuth, useAuth } from './auth/AuthContext.jsx';
import { Login } from './views/auth/Login.jsx';
import { Signup } from './views/auth/Signup.jsx';
import { Overview } from './views/Overview.jsx';
import { LiveMap } from './views/LiveMap.jsx';
import { Fleet } from './views/Fleet.jsx';
import { Sites } from './views/Sites.jsx';
import * as R from './views/reports.jsx';
import { Components, Water, Contracts } from './views/maintenance.jsx';
import { DataMap } from './views/DataMap.jsx';

const ROUTES = {
  overview: Overview, 'live-map': LiveMap, fleet: Fleet, sites: Sites,
  'rep-utilization': R.Utilization, 'rep-cleaning': R.Cleaning, 'rep-tasks': R.Tasks, 'rep-battery': R.Battery, 'rep-uptime': R.Uptime,
  'rep-faults': R.Faults, 'rep-coverage': R.Coverage, 'rep-robots': R.Robots, 'rep-schedule': R.Schedule,
  components: Components, water: Water, contracts: Contracts, 'data-map': DataMap,
};

/** The fleet dashboard. Only mounted once signed in, so fleet data is not loaded for visitors. */
function Dashboard() {
  const { model, error } = useDash();
  if (error) return <div className="boot"><h2>Could not load fleet data</h2><p>{error}</p></div>;
  if (!model) return <div className="boot"><p>Loading fleet…</p></div>;
  return (
    <Routes>
      <Route element={<Layout />}>
        {Object.entries(ROUTES).map(([path, El]) => <Route key={path} path={'/' + path} element={<El />} />)}
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Route>
    </Routes>
  );
}

/** Signed-in users skip the auth pages. */
function GuestOnly({ children }) {
  const { session } = useAuth();
  return session ? <Navigate to="/overview" replace /> : children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<GuestOnly><Login role="tenant" /></GuestOnly>} />
      <Route path="/admin/login" element={<GuestOnly><Login role="superadmin" /></GuestOnly>} />
      <Route path="/signup" element={<GuestOnly><Signup /></GuestOnly>} />
      <Route path="*" element={<RequireAuth><DashboardProvider><Dashboard /></DashboardProvider></RequireAuth>} />
    </Routes>
  );
}
