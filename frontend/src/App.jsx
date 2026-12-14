import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.jsx';
import { useDash } from './state/DashboardContext.jsx';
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

export default function App() {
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
