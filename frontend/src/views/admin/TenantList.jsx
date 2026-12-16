// Super admin: every tenant with its tenant admin and user counts.

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminApi } from '../../admin/adminApi.js';
import { usePage } from '../../admin/AdminLayout.jsx';
import { Pager, StatusBadge, fmtDate } from '../../admin/ui.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Card, Icon } from '../../components/ui.jsx';
import { fleetLabel } from '../../domain/tenancy.js';

const FILTERS = [['', 'All'], ['ACTIVE', 'Active'], ['SUSPENDED', 'Suspended']];

export function TenantList() {
  usePage('Tenants & users', 'Every organisation on the platform and who can sign in to it');
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      adminApi.listTenants({ q, status, page }).then((d) => live && (setData(d), setErr('')), (e) => live && setErr(e.message));
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q, status, page]);
  useEffect(() => setPage(1), [q, status]);

  const s = data?.summary;
  const KPIS = [
    ['Tenants', s?.total, 'Organisations on the platform', '#00A8CC', 'building'],
    ['Active', s?.active, 'Can sign in and see their fleet', '#1FA971', 'check'],
    ['Suspended', s?.suspended, 'Sign-in blocked for all their users', '#D9443F', 'pause'],
    ['Tenant users', s?.users, 'Admins and users across tenants', '#5B93FF', 'users'],
  ];

  const cols = [
    { h: 'Tenant', f: (t) => <div className="acell"><b>{t.name}</b><small className="mono">{t.code}</small></div> },
    { h: 'Tenant admin', f: (t) => t.admins.length
      ? <div className="acell"><b>{t.admins[0].name}{t.admins.length > 1 ? <em> +{t.admins.length - 1}</em> : null}</b><small>{t.admins[0].email}</small></div>
      : <span className="amuted">None</span> },
    { h: 'Users', n: 1, f: (t) => (
      <div className="acell" title={`${t.activeUserCount} active of ${t.userCount}`}>
        <b>{t.activeUserCount}<span className="amuted"> / {t.userCount}</span></b>
        {t.pendingInvites ? <small>{t.pendingInvites} invite{t.pendingInvites > 1 ? 's' : ''} pending</small> : null}
      </div>
    ) },
    { h: 'Fleet size', f: (t) => fleetLabel(t.fleetSize) },
    { h: 'City', f: (t) => t.city || '—' },
    { h: 'Status', f: (t) => <StatusBadge s={t.status} /> },
    { h: 'Created', f: (t) => fmtDate(t.createdAt) },
  ];

  return (
    <>
      <div className="kpis k4">
        {KPIS.map(([l, v, sub, color, icon]) => (
          <div key={l} className="kpi" style={{ '--k': color }}>
            <span className="ki"><Icon n={icon} /></span>
            <span className="kl">{l}</span>
            <b>{v ?? '–'}</b>
            <span className="ks">{sub}</span>
          </div>
        ))}
      </div>

      <Card title="Tenants" sub="Select a tenant to manage its details and users"
        extra={<button className="btn pri" onClick={() => nav('/admin/tenants/new')}><Icon n="plus" />Add tenant</button>}>
        <div className="atools">
          <label className="asearch">
            <Icon n="target" />
            <input type="search" placeholder="Search name, workspace ID, email or city" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tenants" />
          </label>
          <div className="seg" role="group" aria-label="Status">
            {FILTERS.map(([v, l]) => <button key={v} className={status === v ? 'on' : ''} onClick={() => setStatus(v)}>{l}</button>)}
          </div>
        </div>
        {err && <div className="auth-err" role="alert"><span>{err}</span></div>}
        {!data && !err ? <p className="amuted">Loading tenants…</p> : null}
        {data && (data.tenants.length || q || status
          ? <>
              <DataTable cols={cols} rows={data.tenants} onRow={(t) => () => nav(`/admin/tenants/${t.id}`)} className="atable" />
              <Pager page={data.page || 1} pageSize={data.pageSize || 25} total={data.total ?? data.tenants.length} onPage={setPage} />
            </>
          : (
            <div className="aempty">
              <Icon n="building" />
              <b>No tenants yet</b>
              <p>Add the first organisation and its tenant admin to get started.</p>
              <button className="btn pri" onClick={() => nav('/admin/tenants/new')}><Icon n="plus" />Add tenant</button>
            </div>
          ))}
      </Card>
    </>
  );
}
