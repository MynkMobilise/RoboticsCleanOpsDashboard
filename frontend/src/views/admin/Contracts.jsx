// Super admin: AMC/CMC maintenance contracts per tenant, covering some of the tenant's robots.
// Status (active, expiring within 60 days, expired, not started) is worked out from the dates.
// ?open=<id> opens a contract (used by the expiry reminder email); ?tenant=<id> filters by tenant.

import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { adminApi } from '../../admin/adminApi.js';
import { useAdmin, usePage } from '../../admin/AdminLayout.jsx';
import { ConfirmDelete, Modal, Pager, SelectField, fieldErrors, fmtDate } from '../../admin/ui.jsx';
import { Field, FormError } from '../../auth/AuthShell.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Card, Icon } from '../../components/ui.jsx';
import { CONTRACT_STATE, CONTRACT_TYPE, contractState, isoDay } from '../../domain/tenancy.js';
import { DateField } from './RobotMaster.jsx';

export const ContractStateBadge = ({ s }) => <span className={'abadge ct-' + s.toLowerCase()}>{CONTRACT_STATE[s] || s}</span>;
const TYPE_FILTERS = [['', 'All'], ['AMC', 'AMC'], ['CMC', 'CMC']];
const inr = (v) => (v == null ? '—' : '₹' + Number(v).toLocaleString('en-IN'));
export const daysText = (c) => (c.state === 'EXPIRED' ? `Ended ${-c.daysLeft} day${c.daysLeft === -1 ? '' : 's'} ago`
  : c.state === 'UPCOMING' ? `Starts ${fmtDate(c.startDate)}` : c.daysLeft === 0 ? 'Ends today' : `${c.daysLeft} day${c.daysLeft === 1 ? '' : 's'} left`);

export function Contracts() {
  usePage('AMC / CMC contracts', 'Maintenance contracts for each tenant and the robots they cover');
  const { toast } = useAdmin();
  const [params, setParams] = useSearchParams();
  const tenant = params.get('tenant') || '';
  const openId = params.get('open');
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [state, setState] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [err, setErr] = useState('');
  const [dlg, setDlg] = useState(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => { adminApi.tenantOptions().then((d) => setTenants(d.tenants), () => {}); }, []);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      adminApi.listContracts({ q, tenant, type, state, page }).then((d) => live && (setData(d), setErr('')), (e) => live && setErr(e.message));
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q, tenant, type, state, page, tick]);
  useEffect(() => setPage(1), [q, tenant, type, state]);
  useEffect(() => {
    if (!openId) return;
    adminApi.getContract(openId).then((d) => setDlg({ kind: 'edit', c: d.contract }), (e) => setErr(e.message));
  }, [openId]);

  const setParam = (k, v) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const close = () => { setDlg(null); if (openId) setParam('open', ''); };
  const s = data?.summary;
  const KPIS = [
    ['ACTIVE', 'Active', s?.active, 'In force, more than 60 days left', '#1FA971', 'check'],
    ['EXPIRING', 'Expiring soon', s?.expiring, 'End within 60 days', '#F5A524', 'clock'],
    ['EXPIRED', 'Expired', s?.expired, 'Past their end date', '#D9443F', 'alert'],
    ['UPCOMING', 'Not started', s?.upcoming, 'Renewals that start later', '#5B93FF', 'calendar'],
  ];

  const cols = [
    { h: 'Contract', f: (c) => <div className="acell"><b className="mono-b">{c.contractNo}</b><small>{c.provider || '—'}</small></div> },
    { h: 'Tenant', f: (c) => (c.tenant ? <Link to={`/admin/tenants/${c.tenant.id}`} onClick={(e) => e.stopPropagation()}>{c.tenant.name}</Link> : '—') },
    { h: 'Type', f: (c) => <span className={'atype t-' + c.type.toLowerCase()}>{c.type}</span> },
    { h: 'Valid', f: (c) => <div className="acell"><b>{fmtDate(c.startDate)} – {fmtDate(c.endDate)}</b><small className={c.state === 'EXPIRING' ? 'awarn' : ''}>{daysText(c)}</small></div> },
    { h: 'Robots', n: 1, f: (c) => c.robotCount },
    { h: 'PM visits', n: 1, f: (c) => `${c.pmVisitsDone}/${c.pmVisits}` },
    { h: 'Value', n: 1, f: (c) => inr(c.value) },
    { h: 'Status', f: (c) => <ContractStateBadge s={c.state} /> },
  ];

  return (
    <>
      <div className="kpis k4">
        {KPIS.map(([k, l, v, sub, color, icon]) => (
          <button key={k} className={'kpi' + (state === k ? ' on' : '')} style={{ '--k': color }} onClick={() => setState(state === k ? '' : k)} aria-pressed={state === k}>
            <span className="ki"><Icon n={icon} /></span><span className="kl">{l}</span><b>{v ?? '–'}</b><span className="ks">{sub}</span>
          </button>
        ))}
      </div>

      <Card title="Contracts" sub="Soonest end date first. Reminder emails go out 60, 30 and 7 days before a contract ends, and on the day."
        extra={<button className="btn pri" onClick={() => setDlg({ kind: 'add', c: tenant ? { tenantId: Number(tenant) } : null })}><Icon n="plus" />Add contract</button>}>
        <div className="atools">
          <label className="asearch">
            <Icon n="target" />
            <input type="search" placeholder="Search contract number, provider or tenant" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search contracts" />
          </label>
          <div className="seg" role="group" aria-label="Type">
            {TYPE_FILTERS.map(([v, l]) => <button key={v} className={type === v ? 'on' : ''} onClick={() => setType(v)}>{l}</button>)}
          </div>
          <label className="aselect">
            <span>Tenant</span>
            <select value={tenant} onChange={(e) => setParam('tenant', e.target.value)}>
              <option value="">All</option>
              {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          {state && <button className="btn sm" onClick={() => setState('')}>Showing {CONTRACT_STATE[state].toLowerCase()} · clear</button>}
        </div>
        {err && <div className="auth-err" role="alert"><span>{err}</span></div>}
        {!data && !err ? <p className="amuted">Loading contracts…</p> : null}
        {data && (data.contracts.length || q || type || state || tenant ? (
          <>
            <DataTable cols={cols} rows={data.contracts} onRow={(c) => () => adminApi.getContract(c.id).then((d) => setDlg({ kind: 'edit', c: d.contract }), (e) => toast(e.message))} className="atable" />
            {!data.contracts.length && <p className="amuted acenter">No contracts match these filters.</p>}
            <Pager page={data.page || 1} pageSize={data.pageSize || 25} total={data.total ?? data.contracts.length} onPage={setPage} />
          </>
        ) : (
          <div className="aempty">
            <Icon n="calendar" />
            <b>No contracts yet</b>
            <p>Record each tenant's AMC or CMC and the robots it covers, so you are reminded before it ends.</p>
            <button className="btn pri" onClick={() => setDlg({ kind: 'add', c: null })}><Icon n="plus" />Add contract</button>
          </div>
        ))}
      </Card>

      {(dlg?.kind === 'add' || dlg?.kind === 'edit') && (
        <ContractForm key={dlg.c?.id || 'new'} c={dlg.c} tenants={tenants} onClose={close}
          onSaved={(c, verb) => { close(); toast(`${c.contractNo} ${verb}`); refresh(); }}
          onRenew={(c) => setDlg({ kind: 'add', c: renewalOf(c) })}
          onDelete={(c) => setDlg({ kind: 'delete', c })} />
      )}
      {dlg?.kind === 'delete' && (
        <ConfirmDelete title={`Delete ${dlg.c.contractNo}?`} sub={dlg.c.tenant?.name} onClose={close}
          onConfirm={async () => { await adminApi.deleteContract(dlg.c.id); close(); toast(`${dlg.c.contractNo} deleted`); refresh(); }}>
          The contract and its list of covered robots are removed. The robots themselves are not changed. Use this for a contract entered by mistake; an expired contract can simply stay on record.
        </ConfirmDelete>
      )}
    </>
  );
}

/** A new contract for the same tenant and robots, starting the day after this one ends, for the same length. */
function renewalOf(c) {
  const start = new Date(`${c.endDate}T00:00:00Z`);
  const len = Math.round((new Date(`${c.endDate}T00:00:00Z`) - new Date(`${c.startDate}T00:00:00Z`)) / 864e5);
  return {
    renewing: c.contractNo, tenantId: c.tenantId, tenant: c.tenant, type: c.type, provider: c.provider, scope: c.scope, pmVisits: c.pmVisits, value: c.value,
    startDate: isoDay(1, start), endDate: isoDay(len + 1, start), robots: (c.robots || []).filter((r) => r.withTenant),
  };
}

function ContractForm({ c, tenants, onClose, onSaved, onRenew, onDelete }) {
  const editing = !!c?.id;
  const [f, setF] = useState(() => ({
    tenantId: c?.tenantId ? String(c.tenantId) : '', type: c?.type || 'AMC', contractNo: editing ? c.contractNo : '', provider: c?.provider || '',
    startDate: c?.startDate || isoDay(0), endDate: c?.endDate || isoDay(364), pmVisits: String(c?.pmVisits ?? 4), pmVisitsDone: String(editing ? c.pmVisitsDone : 0),
    value: c?.value == null ? '' : String(c.value), scope: c?.scope || '', notes: editing ? c.notes || '' : '',
  }));
  const [sel, setSel] = useState(() => new Set((c?.robots || []).map((r) => r.id)));
  const [robots, setRobots] = useState(null);
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  useEffect(() => {
    if (!f.tenantId) { setRobots(null); return; }
    let live = true;
    setRobots(null);
    adminApi.tenantRobots(f.tenantId).then((d) => live && setRobots(d.robots.filter((r) => r.status !== 'RETIRED' || sel.has(r.id))), () => live && setRobots([]));
    if (!editing && !c?.renewing) setSel(new Set());
    return () => { live = false; };
  }, [f.tenantId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Robots on the contract that have since left the tenant still show, so they can be removed.
  const gone = (c?.robots || []).filter((r) => !r.withTenant && sel.has(r.id));
  const live = editing ? contractState({ startDate: f.startDate || c.startDate, endDate: f.endDate || c.endDate }) : null;

  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (!f.tenantId) e.tenantId = 'Pick a tenant.';
    if (!/^[A-Z0-9._/-]{3,64}$/.test(f.contractNo.trim().toUpperCase())) e.contractNo = 'Use 3–64 letters, digits, dots, dashes or slashes.';
    if (!f.startDate) e.startDate = 'Required.';
    if (!f.endDate) e.endDate = 'Required.';
    else if (f.startDate && f.endDate <= f.startDate) e.endDate = 'Must be after the start date.';
    if (Number(f.pmVisitsDone) > Number(f.pmVisits)) e.pmVisitsDone = 'More than the visits in the contract.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setFormErr('');
    const body = { ...f, tenantId: Number(f.tenantId), contractNo: f.contractNo.trim().toUpperCase(), robotIds: [...sel] };
    try {
      const r = editing ? await adminApi.updateContract(c.id, body) : await adminApi.createContract(body);
      onSaved(r.contract, editing ? 'saved' : 'added');
    } catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); setBusy(false); }
  }

  const title = editing ? c.contractNo : c?.renewing ? `Renew ${c.renewing}` : 'Add contract';
  const sub = editing ? `${c.tenant?.name} · ${CONTRACT_STATE[live.state]} · ${daysText({ ...live, startDate: f.startDate })}` : c?.renewing ? `Same tenant and robots, starting the day after ${c.renewing} ends` : 'AMC or CMC for one tenant';
  return (
    <Modal title={title} sub={sub} onClose={onClose} wide>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="auth-row">
          {editing || c?.renewing
            ? <Field id="k-tenant" label="Tenant" icon="building" value={c.tenant?.name || ''} readOnly />
            : <SelectField id="k-tenant" label="Tenant" value={f.tenantId} onChange={up('tenantId')} error={errs.tenantId}
                options={[['', 'Pick a tenant…'], ...tenants.map((t) => [String(t.id), t.name])]} />}
          <SelectField id="k-type" label="Type" value={f.type} onChange={up('type')} options={Object.entries(CONTRACT_TYPE)} />
        </div>
        <div className="auth-row">
          <Field id="k-no" label="Contract number" icon="key" placeholder="AMC-ACME-27-001" value={f.contractNo} onChange={up('contractNo')} error={errs.contractNo} />
          <Field id="k-provider" label={<>Service provider <em>optional</em></>} icon="building" placeholder="Authorised Keenon service partner" value={f.provider} onChange={up('provider')} />
        </div>
        <div className="auth-row">
          <DateField id="k-start" label="Valid from" value={f.startDate} onChange={up('startDate')} error={errs.startDate} />
          <DateField id="k-end" label="Valid until" value={f.endDate} onChange={up('endDate')} error={errs.endDate} />
        </div>
        <div className="auth-row">
          <Field id="k-visits" label="PM visits in contract" icon="calendar" type="number" min="0" max="52" value={f.pmVisits} onChange={up('pmVisits')} error={errs.pmVisits} />
          <Field id="k-done" label="PM visits done" icon="check" type="number" min="0" max="52" value={f.pmVisitsDone} onChange={up('pmVisitsDone')} error={errs.pmVisitsDone} />
        </div>
        <div className="auth-row">
          <Field id="k-value" label={<>Contract value (₹) <em>optional</em></>} icon="note" type="number" min="0" step="0.01" value={f.value} onChange={up('value')} error={errs.value}
            hint="Only super admins see this." />
          <Field id="k-notes" label={<>Notes <em>optional</em></>} icon="note" value={f.notes} onChange={up('notes')} />
        </div>
        <div className="af">
          <div className="af-top"><label htmlFor="k-scope">Scope <em>optional</em></label></div>
          <div className="af-box"><textarea id="k-scope" rows="2" placeholder="What the contract covers, e.g. preventive visits, labour, spare parts" value={f.scope} onChange={up('scope')} /></div>
        </div>

        <div className="ahead2">
          <h4>Robots covered <span className="amuted">· {sel.size} selected</span></h4>
          {robots?.length ? <button type="button" className="btn sm" onClick={() => setSel(new Set([...robots.map((r) => r.id), ...gone.map((r) => r.id)]))}>Select all {robots.length}</button> : null}
        </div>
        {errs.robotIds && <p className="anote warn">{errs.robotIds}</p>}
        {!f.tenantId ? <p className="amuted">Pick a tenant to choose its robots.</p>
          : !robots ? <p className="amuted">Loading the tenant's robots…</p>
          : !robots.length && !gone.length ? <p className="anote">This tenant has no robots yet. Give it robots from the <Link to="/admin/robots">robot master</Link>, or save the contract now and add robots later.</p>
          : (
            <div className="apick">
              {robots.map((r) => (
                <label key={r.id} className={sel.has(r.id) ? 'on' : ''}>
                  <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />
                  <span><b className="mono-b">{r.serialNo}</b><small>{r.site?.name || 'Not on a site yet'}</small></span>
                </label>
              ))}
              {gone.map((r) => (
                <label key={r.id} className="on gone">
                  <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />
                  <span><b className="mono-b">{r.serialNo}</b><small className="awarn">No longer with this tenant</small></span>
                </label>
              ))}
            </div>
          )}

        <div className="aform-acts">
          {editing && <button type="button" className="btn danger aleft" onClick={() => onDelete(c)}>Delete</button>}
          {editing && <button type="button" className="btn" onClick={() => onRenew(c)}><Icon n="calendar" />Renew</button>}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save contract' : 'Add contract'}</button>
        </div>
      </form>
    </Modal>
  );
}
