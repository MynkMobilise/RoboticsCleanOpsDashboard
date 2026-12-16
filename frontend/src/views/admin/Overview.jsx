// Super admin home: platform-wide numbers, robots per tenant and what needs attention.
// Online/offline per robot arrives with the Keenon API connection.

import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { adminApi } from '../../admin/adminApi.js';
import { usePage } from '../../admin/AdminLayout.jsx';
import { StatusBadge, fmtDate, fmtDateTime } from '../../admin/ui.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Card, Icon } from '../../components/ui.jsx';
import { ROBOT_ACTION } from '../../domain/tenancy.js';
import { MailCard } from '../../admin/MailStatus.jsx';

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export function Overview() {
  usePage('Platform overview', 'Every tenant, robot and user on Robot Fleet Command at a glance');
  const nav = useNavigate();
  const [o, setO] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    adminApi.overview().then((d) => live && (setO(d), setErr('')), (e) => live && setErr(e.message));
    return () => { live = false; };
  }, []);

  if (err) return <div className="auth-err" role="alert"><span>{err}</span></div>;
  if (!o) return <p className="amuted">Loading the platform overview…</p>;

  const KPIS = [
    ['Tenants', o.tenants.total, `${o.tenants.active} active · ${o.tenants.suspended} suspended`, '#00A8CC', 'building', '/admin/tenants'],
    ['Robots with tenants', o.robots.assigned, `of ${plural(o.robots.total, 'robot')} in the master`, '#1FA971', 'robot', '/admin/robots'],
    ['Robots in stock', o.robots.inStock, 'Not given to any tenant yet', '#5B93FF', 'layers', '/admin/robots'],
    ['Not on a site', o.robots.unmapped, 'Given to a tenant, no site yet', o.robots.unmapped ? '#F5A524' : '#1FA971', 'pin', '/admin/robots'],
  ];

  const k = o.contracts || { expiring: [], robotsWithoutContract: 0, expiredLast30Days: 0, active: 0 };
  const attention = [
    k.expiring.length && { icon: 'clock', text: `${plural(k.expiring.length, 'AMC/CMC contract')} ending within 60 days`, hint: k.expiring.slice(0, 3).map((c) => `${c.contractNo} · ${c.tenant?.name} · ${c.daysLeft === 0 ? 'today' : `${c.daysLeft} days`}`).join(', '), to: '/admin/contracts' },
    k.expiredLast30Days && { icon: 'alert', text: `${plural(k.expiredLast30Days, 'contract')} ended in the last 30 days`, hint: 'Renew them, or leave them on record if the customer did not renew.', to: '/admin/contracts' },
    k.robotsWithoutContract && { icon: 'calendar', text: `${plural(k.robotsWithoutContract, 'robot')} with tenants not under any AMC/CMC`, hint: 'Add or edit a contract to cover them.', to: '/admin/contracts' },
    o.robots.unmapped && { icon: 'pin', text: `${plural(o.robots.unmapped, 'robot')} given to tenants but not mapped to a site`, hint: 'The tenant admin maps them under Setup → Sites & robots.', to: '/admin/robots' },
    o.users.pendingInvites && { icon: 'users', text: `${plural(o.users.pendingInvites, 'user')} still to accept their invite`, hint: 'Open the tenant to resend the email or set a password.', to: '/admin/tenants' },
    o.warrantyExpiring.length && { icon: 'shield', text: `${plural(o.warrantyExpiring.length, 'robot')} with warranty ending within 60 days`, hint: o.warrantyExpiring.slice(0, 3).map((w) => `${w.serialNo} (${fmtDate(w.warrantyUntil)})`).join(', '), to: '/admin/robots' },
    o.robots.maintenance && { icon: 'tool', text: `${plural(o.robots.maintenance, 'robot')} marked as in maintenance`, to: '/admin/robots' },
    o.tenants.suspended && { icon: 'pause', text: `${plural(o.tenants.suspended, 'tenant')} suspended`, hint: 'Their users cannot sign in.', to: '/admin/tenants' },
  ].filter(Boolean);

  const cols = [
    { h: 'Tenant', f: (t) => <div className="acell"><b>{t.name}</b><small className="mono">{t.code}</small></div> },
    { h: 'Robots', n: 1, f: (t) => t.robots },
    { h: 'On a site', n: 1, f: (t) => (t.robots
      ? <div className="acell"><b>{t.mapped}<span className="amuted"> / {t.robots}</span></b>{t.robots - t.mapped ? <small className="awarn">{t.robots - t.mapped} not mapped</small> : null}</div>
      : <span className="amuted">—</span>) },
    { h: 'Sites', n: 1, f: (t) => t.sites },
    { h: 'Users', n: 1, f: (t) => t.users },
    { h: 'Status', f: (t) => <StatusBadge s={t.status} /> },
  ];

  return (
    <>
      <div className="kpis k4">
        {KPIS.map(([l, v, sub, color, icon, to]) => (
          <button key={l} className="kpi" style={{ '--k': color }} onClick={() => nav(to)}>
            <span className="ki"><Icon n={icon} /></span>
            <span className="kl">{l}</span>
            <b>{v}</b>
            <span className="ks">{sub}</span>
          </button>
        ))}
      </div>

      <div className="grid g21">
        <Card title="Robots by tenant" sub={`${plural(o.sites.total, 'site')} and ${plural(o.users.total, 'tenant user')} across the platform`}
          extra={<Link className="btn" to="/admin/robots"><Icon n="robot" />Robot master</Link>}>
          {o.perTenant.length
            ? <DataTable cols={cols} rows={o.perTenant} onRow={(t) => () => nav(`/admin/tenants/${t.id}`)} className="atable" />
            : <div className="aempty"><Icon n="building" /><b>No tenants with robots yet</b><p>Give robots to a tenant from the robot master.</p></div>}
        </Card>

        <Card title="Needs attention" sub={attention.length ? 'Things to follow up on' : 'Nothing to follow up right now'}>
          {attention.length ? (
            <ul className="ovlist">
              {attention.map((a) => (
                <li key={a.text}>
                  <Link to={a.to}><span className="ovi"><Icon n={a.icon} /></span><span><b>{a.text}</b>{a.hint ? <small>{a.hint}</small> : null}</span></Link>
                </li>
              ))}
            </ul>
          ) : <div className="aempty"><Icon n="check" /><b>All clear</b><p>Every robot is on a site and every invite is accepted.</p></div>}
          <p className="amuted ovnote"><Icon n="wifi" /> Online and offline status per robot appears here once the Keenon API is connected.</p>
        </Card>
      </div>

      <div className="grid g21">
        <Card title="Recent robot activity" sub="Robots given to tenants and mapped to sites">
          {o.recentActivity.length ? (
            <ul className="ovfeed">
              {o.recentActivity.map((a) => (
                <li key={a.id}>
                  <span className="mono">{a.robot?.serialNo || 'Deleted robot'}</span>
                  <span>{ROBOT_ACTION[a.action] || a.action} {a.action.endsWith('SITE') ? <b>{a.site?.name || 'a site'}</b> : <b>{a.tenant?.name || 'a tenant'}</b>}{a.action.endsWith('SITE') && a.tenant ? <> · {a.tenant.name}</> : null}</span>
                  <small>{fmtDateTime(a.createdAt)}{a.byUser ? ` · ${a.byUser.name}` : ''}</small>
                </li>
              ))}
            </ul>
          ) : <p className="amuted">No robot activity yet.</p>}
        </Card>

        <div className="grid">
        <MailCard />
        <Card title="Newest tenants" extra={<Link className="btn" to="/admin/tenants/new"><Icon n="plus" />Add tenant</Link>}>
          {o.newestTenants.length ? (
            <ul className="ovfeed">
              {o.newestTenants.map((t) => (
                <li key={t.id}>
                  <Link to={`/admin/tenants/${t.id}`}><b>{t.name}</b></Link>
                  <StatusBadge s={t.status} />
                  <small>Added {fmtDate(t.createdAt)}</small>
                </li>
              ))}
            </ul>
          ) : <p className="amuted">No tenants yet.</p>}
        </Card>
        </div>
      </div>
    </>
  );
}
