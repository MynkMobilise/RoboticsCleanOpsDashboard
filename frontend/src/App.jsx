import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.jsx';
import { DashboardProvider, useDash } from './state/DashboardContext.jsx';
import { RequireAuth, homeFor, useAuth } from './auth/AuthContext.jsx';
import { Login } from './views/auth/Login.jsx';
import { Signup } from './views/auth/Signup.jsx';
import { ForgotPassword } from './views/auth/ForgotPassword.jsx';
import { SetPassword } from './views/auth/SetPassword.jsx';
import { SsoComplete } from './views/auth/SsoComplete.jsx';
import { Overview } from './views/Overview.jsx';
import { LiveMap } from './views/LiveMap.jsx';
import { Fleet } from './views/Fleet.jsx';
import { Sites } from './views/Sites.jsx';
import * as R from './views/reports.jsx';
import { Components, Water, Contracts } from './views/maintenance.jsx';
import { DataMap } from './views/DataMap.jsx';
import { AdminLayout } from './admin/AdminLayout.jsx';
import { TenantList } from './views/admin/TenantList.jsx';
import { TenantNew } from './views/admin/TenantNew.jsx';
import { TenantDetail } from './views/admin/TenantDetail.jsx';
import { RobotMaster } from './views/admin/RobotMaster.jsx';
import { Overview as AdminOverview } from './views/admin/Overview.jsx';
import { Contracts as AdminContracts } from './views/admin/Contracts.jsx';
import { AuditLog } from './views/admin/AuditLog.jsx';
import { SuperAdmins } from './views/admin/SuperAdmins.jsx';
import { ActivityLog } from './views/setup/ActivityLog.jsx';
import { SitesRobots } from './views/setup/SitesRobots.jsx';
import { EmptyFleet } from './views/tenant/EmptyFleet.jsx';
import { Team } from './views/tenant/Team.jsx';
import { Profile } from './views/tenant/Profile.jsx';
import { DataExport } from './views/tenant/DataExport.jsx';
import { usePage } from './admin/AdminLayout.jsx';

const ROUTES = {
  overview: Overview, 'live-map': LiveMap, fleet: Fleet, sites: Sites,
  'rep-utilization': R.Utilization, 'rep-cleaning': R.Cleaning, 'rep-tasks': R.Tasks, 'rep-battery': R.Battery, 'rep-uptime': R.Uptime,
  'rep-faults': R.Faults, 'rep-coverage': R.Coverage, 'rep-robots': R.Robots, 'rep-schedule': R.Schedule,
  components: Components, water: Water, contracts: Contracts, 'data-map': DataMap, 'my-sites': SitesRobots, activity: ActivityLog,
  team: Team, profile: Profile, 'rep-export': DataExport,
};
/** Pages that work without any robots; every other page needs at least one robot at an active site. */
const SETUP = new Set(['my-sites', 'activity', 'data-map', 'team', 'profile', 'contracts']);

/** The same profile page inside the super admin console. */
function AdminProfile() {
  usePage('My profile', 'Your details and password');
  return <Profile />;
}

/** The fleet dashboard. Only mounted once signed in, so fleet data is not loaded for visitors. */
function Dashboard() {
  const { model, error } = useDash();
  if (error) return <div className="boot"><h2>Could not load fleet data</h2><p>{error}</p></div>;
  if (!model) return <div className="boot"><p>Loading fleet…</p></div>;
  return (
    <Routes>
      <Route element={<Layout />}>
        {Object.entries(ROUTES).map(([path, El]) => <Route key={path} path={'/' + path} element={SETUP.has(path) || model.ROBOTS.length ? <El /> : <EmptyFleet />} />)}
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Route>
    </Routes>
  );
}

/** Signed-in users skip the auth pages. */
function GuestOnly({ children }) {
  const { session } = useAuth();
  return session ? <Navigate to={homeFor(session)} replace /> : children;
}

/** Tenant dashboard only; super admins go to their console. */
function TenantOnly({ children }) {
  const { session } = useAuth();
  return session.role === 'superadmin' ? <Navigate to={homeFor(session)} replace /> : children;
}

/** Super admin console only; tenants are sent to their dashboard. */
function SuperAdminOnly({ children }) {
  const { session } = useAuth();
  return session.role === 'superadmin' ? children : <Navigate to={homeFor(session)} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<GuestOnly><Login role="tenant" /></GuestOnly>} />
      <Route path="/admin/login" element={<GuestOnly><Login role="superadmin" /></GuestOnly>} />
      <Route path="/signup" element={<GuestOnly><Signup /></GuestOnly>} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/set-password" element={<SetPassword />} />
      <Route path="/sso/complete" element={<SsoComplete />} />
      <Route path="/admin" element={<RequireAuth><SuperAdminOnly><AdminLayout /></SuperAdminOnly></RequireAuth>}>
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="overview" element={<AdminOverview />} />
        <Route path="tenants" element={<TenantList />} />
        <Route path="tenants/new" element={<TenantNew />} />
        <Route path="tenants/:tenantId" element={<TenantDetail />} />
        <Route path="robots" element={<RobotMaster />} />
        <Route path="contracts" element={<AdminContracts />} />
        <Route path="audit" element={<AuditLog />} />
        <Route path="users" element={<SuperAdmins />} />
        <Route path="profile" element={<AdminProfile />} />
        <Route path="*" element={<Navigate to="overview" replace />} />
      </Route>
      <Route path="*" element={<RequireAuth><TenantOnly><DashboardProvider><Dashboard /></DashboardProvider></TenantOnly></RequireAuth>} />
    </Routes>
  );
}
