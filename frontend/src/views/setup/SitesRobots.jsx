// Tenant side: the organisation's sites and which of its robots work at each.
// Robots arrive here when the Mobilise super admin gives them to the tenant; the tenant admin maps them to sites.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { tenantApi } from '../../tenant/tenantApi.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useDash } from '../../state/DashboardContext.jsx';
import { ConfirmDelete, Modal, RobotStatusBadge, SelectField, fieldErrors, fmtDate } from '../../admin/ui.jsx';
import { Field, FormError } from '../../auth/AuthShell.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Card, Icon } from '../../components/ui.jsx';
import { PHONE_RE } from '../../domain/tenancy.js';

export function SitesRobots() {
  const { session } = useAuth();
  const { toast, reload } = useDash();
  const isAdmin = session.user.role === 'TENANT_ADMIN';
  const [sites, setSites] = useState(null);
  const [robots, setRobots] = useState(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState('all'); // all | none | <siteId>
  const [sel, setSel] = useState(() => new Set());
  const [dlg, setDlg] = useState(null);
  const [busy, setBusy] = useState(0);

  const load = useCallback(() => Promise.all([tenantApi.listSites(), tenantApi.listRobots()])
    .then(([s, r]) => { setSites(s.sites); setRobots(r.robots); setErr(''); }, (e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => (robots || []).filter((r) => filter === 'all' || (filter === 'none' ? !r.siteId : r.siteId === Number(filter))), [robots, filter]);
  useEffect(() => setSel(new Set()), [filter]);

  if (err && !robots) return <Card title="Sites & robots" sub={err} />;
  if (!robots) return <p className="amuted">Loading sites and robots…</p>;

  const activeSites = sites.filter((s) => s.status === 'ACTIVE');
  const unmapped = robots.filter((r) => !r.siteId).length;
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOn = shown.length > 0 && shown.every((r) => sel.has(r.id));

  async function map(ids, siteId) {
    setBusy(ids.length === 1 ? ids[0] : -1);
    try {
      const r = await tenantApi.mapRobots(ids, siteId);
      const name = siteId ? sites.find((s) => s.id === siteId)?.name : null;
      toast(r.changed ? (siteId ? `${r.changed} robot${r.changed > 1 ? 's' : ''} mapped to ${name}` : `${r.changed} robot${r.changed > 1 ? 's' : ''} removed from site`) : 'Nothing changed');
      setSel(new Set());
      await load(); reload();
    } catch (e) { toast(e.message); }
    setBusy(0);
  }

  const cols = [
    ...(isAdmin ? [{ key: 'sel', h: <input type="checkbox" aria-label="Select all" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(shown.map((r) => r.id)))} />,
      f: (r) => <input type="checkbox" aria-label={`Select ${r.serialNo}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} /> }] : []),
    { h: 'Robot', f: (r) => <div className="acell"><b className="mono-b">{r.serialNo}</b><small>{r.name || `${r.manufacturer} ${r.model}`}</small></div> },
    { h: 'Site', f: (r) => (isAdmin ? (
      <select className="ainline" value={r.siteId || ''} disabled={!!busy} aria-label={`Site for ${r.serialNo}`}
        onChange={(e) => map([r.id], e.target.value ? Number(e.target.value) : null)}>
        <option value="">Not mapped</option>
        {sites.filter((s) => s.status === 'ACTIVE' || s.id === r.siteId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    ) : (r.site?.name || <span className="amuted">Not mapped</span>)) },
    { h: 'Status', f: (r) => <RobotStatusBadge s={r.status} /> },
    { h: 'Warranty until', f: (r) => fmtDate(r.warrantyUntil) },
    { h: 'With you since', f: (r) => fmtDate(r.assignedAt) },
  ];

  return (
    <>
      <Card title="Sites" sub={isAdmin ? 'Add the buildings where your robots work, then map each robot to its site.' : 'Your organisation’s sites. Your tenant admin manages them.'}
        extra={isAdmin ? <button className="btn pri" onClick={() => setDlg({ kind: 'site' })}><Icon n="plus" />Add site</button> : null}>
        <div className="asitegrid">
          <button className={'asite' + (filter === 'all' ? ' on' : '')} onClick={() => setFilter('all')}>
            <header><h5>All robots</h5></header><span className="big">{robots.length}</span><small>Given to you by Mobilise</small>
          </button>
          {sites.map((s) => (
            <div key={s.id} className={'asite' + (filter === String(s.id) ? ' on' : '')} role="button" tabIndex={0}
              onClick={() => setFilter(String(s.id))} onKeyDown={(e) => { if (e.key === 'Enter') setFilter(String(s.id)); }}>
              <header>
                <h5>{s.name}</h5>
                {s.status !== 'ACTIVE' && <span className="abadge s-inactive">Inactive</span>}
              </header>
              <span className="big">{s.robotCount}</span>
              <small>{[s.city, s.floors ? `${s.floors} floor${s.floors > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ') || 'Robots at this site'}</small>
              {isAdmin && <div className="acts"><button className="btn sm" onClick={(e) => { e.stopPropagation(); setDlg({ kind: 'site', site: s }); }}><Icon n="pencil" />Edit</button></div>}
            </div>
          ))}
          {unmapped > 0 && (
            <button className={'asite unm' + (filter === 'none' ? ' on' : '')} onClick={() => setFilter('none')}>
              <header><h5>Not mapped</h5></header><span className="big">{unmapped}</span><small>{isAdmin ? 'Choose a site for these robots' : 'Waiting for your tenant admin'}</small>
            </button>
          )}
        </div>
        {!sites.length && isAdmin && <p className="anote">No sites yet. Add your first site, then map robots to it.</p>}
      </Card>

      <Card title={filter === 'all' ? 'Robots' : filter === 'none' ? 'Robots not mapped to a site' : `Robots at ${sites.find((s) => String(s.id) === filter)?.name || 'site'}`}
        sub={robots.length ? (isAdmin ? 'Change a robot’s site in the list, or select several and map them together.' : 'Robots your organisation has, and where they work.') : 'Mobilise has not given your organisation any robots yet.'}>
        {isAdmin && sel.size > 0 && (
          <div className="abulk">
            <b>{sel.size} selected</b>
            <button className="btn pri sm" disabled={!activeSites.length} onClick={() => setDlg({ kind: 'map' })}>Map to site…</button>
            <button className="btn sm" onClick={() => map([...sel], null)}>Remove from site</button>
            <button className="btn sm" onClick={() => setSel(new Set())}>Clear</button>
          </div>
        )}
        <DataTable cols={cols} rows={shown} className="atable" />
      </Card>

      {dlg?.kind === 'site' && <SiteForm site={dlg.site} onClose={() => setDlg(null)} onSaved={async (s, isNew) => { setDlg(null); toast(isNew ? `Site ${s.name} added` : 'Site saved'); await load(); reload(); }}
        onDelete={() => setDlg({ kind: 'deleteSite', site: dlg.site })} />}
      {dlg?.kind === 'deleteSite' && (
        <ConfirmDelete title={`Delete ${dlg.site.name}?`} action="Delete site" onClose={() => setDlg(null)}
          onConfirm={async () => { await tenantApi.deleteSite(dlg.site.id); setDlg(null); if (filter === String(dlg.site.id)) setFilter('all'); toast(`${dlg.site.name} deleted`); await load(); reload(); }}>
          {dlg.site.robotCount ? `It still has ${dlg.site.robotCount} robot(s). Move them to another site or unmap them first.` : 'The site is removed. Robot history that mentions it is kept. To keep it for later, set it to Inactive instead.'}
        </ConfirmDelete>
      )}
      {dlg?.kind === 'map' && (
        <MapDialog count={sel.size} sites={activeSites} onClose={() => setDlg(null)} onPick={async (siteId) => { setDlg(null); await map([...sel], siteId); }} />
      )}
    </>
  );
}

function MapDialog({ count, sites, onClose, onPick }) {
  const [siteId, setSiteId] = useState(String(sites[0]?.id || ''));
  return (
    <Modal title={`Map ${count} robot${count > 1 ? 's' : ''} to a site`} onClose={onClose}>
      <SelectField id="m-site" label="Site" value={siteId} onChange={(e) => setSiteId(e.target.value)} options={sites.map((s) => [String(s.id), s.name])} />
      <div className="aform-acts">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn pri" disabled={!siteId} onClick={() => onPick(Number(siteId))}>Map robots</button>
      </div>
    </Modal>
  );
}

function SiteForm({ site, onClose, onSaved, onDelete }) {
  const [f, setF] = useState({ name: site?.name || '', city: site?.city || '', address: site?.address || '', floors: site?.floors ?? '',
    contactName: site?.contactName || '', contactPhone: site?.contactPhone || '', status: site?.status || 'ACTIVE' });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (f.name.trim().length < 2) e.name = 'Enter the site name.';
    if (f.floors !== '' && !(Number.isInteger(Number(f.floors)) && Number(f.floors) >= 1 && Number(f.floors) <= 200)) e.floors = 'Enter a number from 1 to 200.';
    if (f.contactPhone && !PHONE_RE.test(f.contactPhone.trim())) e.contactPhone = 'Enter a valid phone number, or leave it blank.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setFormErr('');
    const body = { ...f, name: f.name.trim(), floors: f.floors === '' ? null : Number(f.floors) };
    try {
      const r = site ? await tenantApi.updateSite(site.id, body) : await tenantApi.createSite(body);
      await onSaved(r.site, !site);
    } catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); setBusy(false); }
  }

  return (
    <Modal title={site ? 'Edit site' : 'Add site'} sub={site?.name} onClose={onClose} wide>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="auth-row">
          <Field id="s-name" label="Site name" icon="org" placeholder="Cyber Hub Tower B" value={f.name} onChange={up('name')} error={errs.name} />
          <Field id="s-city" label={<>City <em>optional</em></>} icon="pin" value={f.city} onChange={up('city')} />
        </div>
        <Field id="s-address" label={<>Address <em>optional</em></>} icon="org" value={f.address} onChange={up('address')} />
        <div className="auth-row">
          <Field id="s-floors" label={<>Floors <em>optional</em></>} icon="key" type="number" min="1" max="200" value={f.floors} onChange={up('floors')} error={errs.floors} />
          <SelectField id="s-status" label="Status" value={f.status} onChange={up('status')} options={[['ACTIVE', 'Active'], ['INACTIVE', 'Inactive']]} />
        </div>
        <div className="auth-row">
          <Field id="s-cname" label={<>Site contact <em>optional</em></>} icon="user" value={f.contactName} onChange={up('contactName')} />
          <Field id="s-cphone" label={<>Contact phone <em>optional</em></>} icon="phone" type="tel" value={f.contactPhone} onChange={up('contactPhone')} error={errs.contactPhone} />
        </div>
        <div className="aform-acts">
          {site && <button type="button" className="btn danger aleft" disabled={site.robotCount > 0} title={site.robotCount ? 'Move or unmap its robots first' : undefined} onClick={onDelete}>Delete site</button>}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Saving…' : site ? 'Save site' : 'Add site'}</button>
        </div>
      </form>
    </Modal>
  );
}
