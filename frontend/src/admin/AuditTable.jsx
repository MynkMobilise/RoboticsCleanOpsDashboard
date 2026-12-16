// The audit log table with its filters, shared by the super admin page and the tenant admin's activity page.
// load({ q, entity, action, tenant, hideLogins, from, to, page }) returns { entries, total, page, pageSize, actions }.

import { useEffect, useState } from 'react';
import { Pager } from './ui.jsx';
import { Icon } from '../components/ui.jsx';
import { AUDIT_ACTION, AUDIT_ENTITY, actionTone } from '../domain/audit.js';

const when = (iso) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const ROLE = { SUPER_ADMIN: 'Super admin', TENANT_ADMIN: 'Tenant admin', TENANT_USER: 'User' };

function Details({ d }) {
  if (!d) return null;
  return (
    <dl className="audit-d">
      {Object.entries(d).map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd>{Array.isArray(v) && v.length === 2 && k !== 'robots' && k !== 'to' && k !== 'fromTenantIds'
          ? <><s>{String(v[0] ?? '—')}</s> → <b>{String(v[1] ?? '—')}</b></>
          : Array.isArray(v) ? v.join(', ') : String(v)}</dd></div>
      ))}
    </dl>
  );
}

export function AuditTable({ load, tenants, fixed = {}, compact = false, tick = 0 }) {
  const [f, setF] = useState({ q: '', entity: '', action: '', tenant: '', hideLogins: true, from: '', to: '', ...fixed });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const set = (k) => (e) => { const v = e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e; setF((p) => ({ ...p, [k]: v })); setPage(1); };

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      load({ ...f, page, pageSize: compact ? 10 : 25 }).then((d) => live && (setData(d), setErr('')), (e) => live && setErr(e.message));
    }, f.q ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [f, page, tick, load, compact]);

  const actions = data?.actions || [];
  return (
    <>
      {!compact && (
        <div className="atools audit-tools">
          <label className="asearch"><Icon n="target" /><input type="search" placeholder="Search what happened, a name, email or serial number" value={f.q} onChange={set('q')} aria-label="Search the log" /></label>
          <label className="aselect"><span>Area</span>
            <select value={f.entity} onChange={set('entity')}><option value="">All</option>{Object.entries(AUDIT_ENTITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          <label className="aselect"><span>Action</span>
            <select value={f.action} onChange={set('action')}><option value="">All</option>{actions.map((a) => <option key={a.action} value={a.action}>{AUDIT_ACTION[a.action] || a.action} ({a.count})</option>)}</select>
          </label>
          {tenants && (
            <label className="aselect"><span>Tenant</span>
              <select value={f.tenant} onChange={set('tenant')}><option value="">All</option><option value="platform">Platform only</option>{tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            </label>
          )}
          <label className="aselect"><span>From</span><input type="date" value={f.from} onChange={set('from')} /></label>
          <label className="aselect"><span>To</span><input type="date" value={f.to} onChange={set('to')} /></label>
          <label className="achk"><input type="checkbox" checked={!f.hideLogins} onChange={(e) => set('hideLogins')(!e.target.checked)} />Show sign-ins and sign-outs</label>
        </div>
      )}
      {err && <div className="auth-err" role="alert"><span>{err}</span></div>}
      {!data && !err ? <p className="amuted">Loading the log…</p> : null}
      {data && !data.entries.length ? <p className="amuted acenter">{compact ? 'Nothing recorded yet.' : 'No entries match these filters.'}</p> : null}
      {data?.entries.length ? (
        <ol className={'audit' + (compact ? ' compact' : '')}>
          {data.entries.map((e) => (
            <li key={e.id} className={open === e.id ? 'open' : ''}>
              <button type="button" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id} disabled={!e.details && compact}>
                <time dateTime={e.createdAt}>{when(e.createdAt)}</time>
                <span className={'achip ' + actionTone(e.action)}>{AUDIT_ACTION[e.action] || e.action}</span>
                <span className="audit-s">{e.summary}</span>
                <span className="audit-who">{e.actor ? <>{e.actor.name}{e.actor.role ? <small>{ROLE[e.actor.role]}</small> : null}</> : <em>Unknown</em>}</span>
                {tenants && !compact ? <span className="audit-t">{e.tenant?.name || (e.tenant ? `Tenant #${e.tenant.id}` : <em>Platform</em>)}</span> : null}
              </button>
              {open === e.id && (
                <div className="audit-x">
                  <Details d={e.details} />
                  <p className="amuted">{e.entityType.toLowerCase()} {e.entityLabel ? `· ${e.entityLabel}` : ''}{e.ip ? ` · from ${e.ip}` : ''} · entry #{e.id}</p>
                </div>
              )}
            </li>
          ))}
        </ol>
      ) : null}
      {data && !compact ? <Pager page={data.page || 1} pageSize={data.pageSize || 25} total={data.total} onPage={setPage} /> : null}
    </>
  );
}
