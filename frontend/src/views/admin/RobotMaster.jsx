// Super admin: robot master. Add robots (one or many), edit them, and give them to tenants.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { adminApi } from '../../admin/adminApi.js';
import { useAdmin, usePage } from '../../admin/AdminLayout.jsx';
import { ConfirmDelete, Modal, Pager, RobotStatusBadge, SelectField, fieldErrors, fmtDate, fmtDateTime } from '../../admin/ui.jsx';
import { Field, FormError } from '../../auth/AuthShell.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Card, Icon } from '../../components/ui.jsx';
import { ROBOT_ACTION, ROBOT_STATUS } from '../../domain/tenancy.js';

const STATUS_FILTERS = [['', 'All'], ['ACTIVE', 'Active'], ['MAINTENANCE', 'Maintenance'], ['RETIRED', 'Retired']];

export function RobotMaster() {
  usePage('Robot master', 'Every robot on the platform and which tenant it belongs to');
  const { toast } = useAdmin();
  const [params, setParams] = useSearchParams();
  const tenant = params.get('tenant') || '';
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState(() => new Set());
  const [dlg, setDlg] = useState(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => { adminApi.tenantOptions().then((d) => setTenants(d.tenants), () => {}); }, []);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      adminApi.listRobots({ q, status, tenant, page }).then((d) => { if (live) { setData(d); setErr(''); } }, (e) => live && setErr(e.message));
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q, status, tenant, page, tick]);
  useEffect(() => { setSel(new Set()); setPage(1); }, [q, status, tenant]);

  const rows = data?.robots || [];
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const chosen = useMemo(() => rows.filter((r) => sel.has(r.id)), [rows, sel]);
  const s = data?.summary;

  const KPIS = [
    ['Robots', s?.total, 'In the robot master', '#00A8CC', 'robot'],
    ['With tenants', s?.assigned, 'Given to an organisation', '#1FA971', 'building'],
    ['In stock', s?.unassigned, 'Not given to any tenant yet', '#5B93FF', 'layers'],
    ['Maintenance', s?.maintenance, 'Marked as under maintenance', '#E9A019', 'tool'],
  ];

  const cols = [
    { h: <input type="checkbox" aria-label="Select all" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((r) => r.id)))} />,
      key: 'sel', f: (r) => <input type="checkbox" aria-label={`Select ${r.serialNo}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} /> },
    { h: 'Robot', f: (r) => <div className="acell"><b className="mono-b">{r.serialNo}</b><small>{r.name || `${r.manufacturer} ${r.model}`}</small></div> },
    { h: 'Model', f: (r) => r.model },
    { h: 'Tenant', f: (r) => (r.tenant ? <Link to={`/admin/tenants/${r.tenant.id}`} onClick={(e) => e.stopPropagation()}>{r.tenant.name}</Link> : <span className="amuted">In stock</span>) },
    { h: 'Site', f: (r) => r.site?.name || <span className="amuted">{r.tenant ? 'Not mapped yet' : '—'}</span> },
    { h: 'Status', f: (r) => <RobotStatusBadge s={r.status} /> },
    { h: 'Warranty until', f: (r) => fmtDate(r.warrantyUntil) },
  ];

  return (
    <>
      <div className="kpis k4">
        {KPIS.map(([l, v, sub, color, icon]) => (
          <div key={l} className="kpi" style={{ '--k': color }}>
            <span className="ki"><Icon n={icon} /></span><span className="kl">{l}</span><b>{v ?? '–'}</b><span className="ks">{sub}</span>
          </div>
        ))}
      </div>

      <Card title="Robots" sub="Select robots to give them to a tenant. The tenant admin then maps them to their sites."
        extra={<button className="btn pri" onClick={() => setDlg({ kind: 'add' })}><Icon n="plus" />Add robots</button>}>
        <div className="atools">
          <label className="asearch">
            <Icon n="target" />
            <input type="search" placeholder="Search serial number, name or Keenon device ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search robots" />
          </label>
          <label className="aselect">
            <span>Tenant</span>
            <select value={tenant} onChange={(e) => setParams(e.target.value ? { tenant: e.target.value } : {})}>
              <option value="">All</option>
              <option value="none">In stock (no tenant)</option>
              {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          <div className="seg" role="group" aria-label="Status">
            {STATUS_FILTERS.map(([v, l]) => <button key={v} className={status === v ? 'on' : ''} onClick={() => setStatus(v)}>{l}</button>)}
          </div>
        </div>
        {sel.size > 0 && (
          <div className="abulk" role="region" aria-label="Selected robots">
            <b>{sel.size} selected</b>
            <button className="btn pri sm" onClick={() => setDlg({ kind: 'assign' })}>Give to tenant…</button>
            {chosen.some((r) => r.tenantId) && <button className="btn sm" onClick={() => setDlg({ kind: 'unassign' })}>Take back to stock</button>}
            <button className="btn sm" onClick={() => setSel(new Set())}>Clear</button>
          </div>
        )}
        {err && <div className="auth-err" role="alert"><span>{err}</span></div>}
        {!data && !err ? <p className="amuted">Loading robots…</p> : null}
        {data && (data.summary.total
          ? <>
              <DataTable cols={cols} rows={rows} onRow={(r) => () => setDlg({ kind: 'edit', robot: r })} className="atable" />
              <Pager page={data.page || 1} pageSize={data.pageSize || 25} total={data.total ?? rows.length} onPage={setPage} />
            </>
          : (
            <div className="aempty">
              <Icon n="robot" /><b>No robots yet</b>
              <p>Add robots by serial number, then give them to tenants.</p>
              <button className="btn pri" onClick={() => setDlg({ kind: 'add' })}><Icon n="plus" />Add robots</button>
            </div>
          ))}
      </Card>

      {dlg?.kind === 'add' && <AddRobots tenants={tenants} defaultTenant={tenant && tenant !== 'none' ? tenant : ''} onClose={() => setDlg(null)}
        onSaved={(n) => { setDlg(null); refresh(); toast(`${n} robot${n > 1 ? 's' : ''} added`); }} />}
      {dlg?.kind === 'assign' && <AssignTenant robots={chosen} tenants={tenants} onClose={() => setDlg(null)}
        onSaved={(r, name) => { setDlg(null); setSel(new Set()); refresh(); toast(r.changed ? `${r.changed} robot${r.changed > 1 ? 's' : ''} given to ${name}` : 'Nothing changed'); }} />}
      {dlg?.kind === 'unassign' && <Unassign robots={chosen.filter((r) => r.tenantId)} onClose={() => setDlg(null)}
        onSaved={(r) => { setDlg(null); setSel(new Set()); refresh(); toast(`${r.changed} robot${r.changed > 1 ? 's' : ''} back in stock`); }} />}
      {dlg?.kind === 'edit' && <EditRobot robot={dlg.robot} onClose={() => setDlg(null)} onSaved={() => { setDlg(null); refresh(); toast('Robot saved'); }}
        onDelete={() => setDlg({ kind: 'delete', robot: dlg.robot })} />}
      {dlg?.kind === 'delete' && (
        <ConfirmDelete title={`Delete ${dlg.robot.serialNo}?`} sub="Robot master" action="Delete robot" onClose={() => setDlg(null)}
          onConfirm={async () => { await adminApi.deleteRobot(dlg.robot.id); setDlg(null); refresh(); toast(`${dlg.robot.serialNo} deleted`); }}>
          Use this only for a robot added by mistake. It is removed from the robot master with its history. To stop using a real robot, set its status to Retired instead.
        </ConfirmDelete>
      )}
    </>
  );
}

const MODEL_OPTS = [['KLEENBOT C40', 'Keenon KLEENBOT C40'], ['KLEENBOT C30', 'Keenon KLEENBOT C30'], ['Other', 'Other model']];

function AddRobots(props) {
  const [mode, setMode] = useState('one');
  return (
    <Modal title="Add robots" sub="Add one robot with all its details, or several at once by serial number" onClose={props.onClose} wide>
      <div className="seg aseg" role="tablist" aria-label="How many">
        <button role="tab" aria-selected={mode === 'one'} className={mode === 'one' ? 'on' : ''} onClick={() => setMode('one')}>One robot</button>
        <button role="tab" aria-selected={mode === 'many'} className={mode === 'many' ? 'on' : ''} onClick={() => setMode('many')}>Several robots</button>
      </div>
      {mode === 'one' ? <AddOneRobot {...props} /> : <AddManyRobots {...props} />}
    </Modal>
  );
}

const tenantOpts = (tenants) => [['', 'Keep in stock'], ...tenants.filter((t) => t.status === 'ACTIVE').map((t) => [String(t.id), t.name])];

function AddOneRobot({ tenants, defaultTenant, onClose, onSaved }) {
  const [f, setF] = useState({ serialNo: '', name: '', model: 'KLEENBOT C40', keenonDeviceId: '', purchaseDate: '', warrantyUntil: '', notes: '', tenantId: defaultTenant });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (!/^[A-Z0-9._/-]{3,64}$/.test(f.serialNo.trim().toUpperCase())) e.serialNo = 'Use 3–64 letters, digits, dots, dashes or slashes.';
    if (f.model.trim().length < 2) e.model = 'Enter the model.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setFormErr('');
    try {
      await adminApi.createRobot({ ...f, serialNo: f.serialNo.trim().toUpperCase(), model: f.model.trim(), tenantId: f.tenantId ? Number(f.tenantId) : null });
      onSaved(1);
    } catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); setBusy(false); }
  }
  return (
    <>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="auth-row">
          <Field id="o-serial" label="Serial number" icon="key" placeholder="C40-2412-001" value={f.serialNo} onChange={up('serialNo')} error={errs.serialNo} autoFocus />
          <Field id="o-name" label={<>Nickname <em>optional</em></>} icon="robot" placeholder="Lobby bot" value={f.name} onChange={up('name')} />
        </div>
        <div className="auth-row">
          <Field id="o-model" label="Model" icon="key" value={f.model} onChange={up('model')} error={errs.model} />
          <Field id="o-keenon" label={<>Keenon device ID <em>optional</em></>} icon="plug" value={f.keenonDeviceId} onChange={up('keenonDeviceId')} error={errs.keenonDeviceId} />
        </div>
        <div className="auth-row">
          <DateField id="o-bought" label={<>Purchase date <em>optional</em></>} value={f.purchaseDate} onChange={up('purchaseDate')} />
          <DateField id="o-warranty" label={<>Warranty until <em>optional</em></>} value={f.warrantyUntil} onChange={up('warrantyUntil')} />
        </div>
        <div className="auth-row">
          <SelectField id="o-tenant" label={<>Give to tenant <em>optional</em></>} value={f.tenantId} onChange={up('tenantId')} options={tenantOpts(tenants)} />
          <Field id="o-notes" label={<>Notes <em>optional</em></>} icon="note" value={f.notes} onChange={up('notes')} />
        </div>
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Adding…' : 'Add robot'}</button>
        </div>
      </form>
    </>
  );
}

function AddManyRobots({ tenants, defaultTenant, onClose, onSaved }) {
  const [f, setF] = useState({ serials: '', model: 'KLEENBOT C40', otherModel: '', purchaseDate: '', warrantyUntil: '', tenantId: defaultTenant });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const serials = f.serials.split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);

  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (!serials.length) e.serials = 'Enter at least one serial number.';
    else if (serials.some((x) => !/^[A-Z0-9._/-]{3,64}$/.test(x))) e.serials = 'Serial numbers use letters, digits, dots, dashes or slashes (3–64 characters).';
    if (f.model === 'Other' && f.otherModel.trim().length < 2) e.otherModel = 'Enter the model name.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setFormErr('');
    try {
      const r = await adminApi.bulkRobots({ serialNos: serials, model: f.model === 'Other' ? f.otherModel.trim() : f.model,
        purchaseDate: f.purchaseDate, warrantyUntil: f.warrantyUntil, tenantId: f.tenantId ? Number(f.tenantId) : null });
      onSaved(r.robots.length);
    } catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); setBusy(false); }
  }

  return (
    <>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className={'af' + (errs.serials ? ' bad' : '')}>
          <div className="af-top"><label htmlFor="r-serials">Serial numbers <em>one per line, or separated by commas</em></label><span className="af-lbl">{serials.length ? `${serials.length} robot${serials.length > 1 ? 's' : ''}` : ''}</span></div>
          <textarea id="r-serials" className="atext" rows={5} placeholder={'C40-2412-001\nC40-2412-002\nC40-2412-003'} value={f.serials} onChange={up('serials')} autoFocus />
          {errs.serials && <p className="af-msg">{errs.serials}</p>}
        </div>
        <div className="auth-row">
          <SelectField id="r-model" label="Model" value={f.model} onChange={up('model')} options={MODEL_OPTS} />
          {f.model === 'Other'
            ? <Field id="r-other" label="Model name" icon="key" value={f.otherModel} onChange={up('otherModel')} error={errs.otherModel} />
            : <SelectField id="r-tenant" label={<>Give to tenant <em>optional</em></>} value={f.tenantId} onChange={up('tenantId')} options={tenantOpts(tenants)} />}
        </div>
        {f.model === 'Other' && <SelectField id="r-tenant" label={<>Give to tenant <em>optional</em></>} value={f.tenantId} onChange={up('tenantId')} options={tenantOpts(tenants)} />}
        <div className="auth-row">
          <DateField id="r-bought" label={<>Purchase date <em>optional</em></>} value={f.purchaseDate} onChange={up('purchaseDate')} />
          <DateField id="r-warranty" label={<>Warranty until <em>optional</em></>} value={f.warrantyUntil} onChange={up('warrantyUntil')} />
        </div>
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Adding…' : `Add ${serials.length || ''} robot${serials.length === 1 ? '' : 's'}`}</button>
        </div>
      </form>
    </>
  );
}

export const DateField = ({ id, label, value, onChange, error }) => (
  <div className={'af' + (error ? ' bad' : '')}>
    <div className="af-top"><label htmlFor={id}>{label}</label></div>
    <div className="af-box"><input id={id} type="date" value={value || ''} onChange={onChange} aria-invalid={!!error} /></div>
    {error && <p className="af-msg">{error}</p>}
  </div>
);

function RobotChips({ robots }) {
  return <div className="achips">{robots.slice(0, 12).map((r) => <span key={r.id} className="mono">{r.serialNo}</span>)}{robots.length > 12 ? <span className="amuted">+{robots.length - 12} more</span> : null}</div>;
}

function AssignTenant({ robots, tenants, onClose, onSaved }) {
  const active = tenants.filter((t) => t.status === 'ACTIVE');
  const [tenantId, setTenantId] = useState(active[0] ? String(active[0].id) : '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const moving = robots.filter((r) => r.tenantId && String(r.tenantId) !== tenantId);
  async function go() {
    if (!tenantId) { setErr('Choose a tenant.'); return; }
    setBusy(true);
    try { onSaved(await adminApi.assignRobots(robots.map((r) => r.id), Number(tenantId)), active.find((t) => String(t.id) === tenantId).name); }
    catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal title={`Give ${robots.length} robot${robots.length > 1 ? 's' : ''} to a tenant`} onClose={onClose}>
      <FormError msg={err} />
      <RobotChips robots={robots} />
      <SelectField id="a-tenant" label="Tenant" value={tenantId} onChange={(e) => setTenantId(e.target.value)} options={active.map((t) => [String(t.id), `${t.name} (${t.code})`])} />
      {moving.length > 0 && <p className="anote warn">{moving.length} of these already belong to another tenant. They will move, and their site mapping there is cleared.</p>}
      <p className="anote">The tenant admin will see them under “Sites &amp; robots” and can map them to sites.</p>
      <div className="aform-acts">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn pri" disabled={busy || !tenantId} onClick={go}>{busy ? 'Saving…' : 'Give to tenant'}</button>
      </div>
    </Modal>
  );
}

function Unassign({ robots, onClose, onSaved }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try { onSaved(await adminApi.assignRobots(robots.map((r) => r.id), null)); } catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal title={`Take ${robots.length} robot${robots.length > 1 ? 's' : ''} back to stock?`} onClose={onClose}>
      <FormError msg={err} />
      <RobotChips robots={robots} />
      <p className="anote">They are removed from their tenant and site. The history is kept.</p>
      <div className="aform-acts">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn danger solid" disabled={busy} onClick={go}>{busy ? 'Saving…' : 'Take back'}</button>
      </div>
    </Modal>
  );
}

function EditRobot({ robot, onClose, onSaved, onDelete }) {
  const [f, setF] = useState({ serialNo: robot.serialNo, name: robot.name || '', model: robot.model, keenonDeviceId: robot.keenonDeviceId || '',
    purchaseDate: robot.purchaseDate || '', warrantyUntil: robot.warrantyUntil || '', notes: robot.notes || '', status: robot.status });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(null);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  useEffect(() => { adminApi.getRobot(robot.id).then((d) => setHistory(d.history), () => setHistory([])); }, [robot.id]);

  async function submit(ev) {
    ev.preventDefault();
    if (!/^[A-Z0-9._/-]{3,64}$/.test(f.serialNo.trim().toUpperCase())) { setErrs({ serialNo: 'Use letters, digits, dots, dashes or slashes.' }); return; }
    setBusy(true); setFormErr('');
    try { await adminApi.updateRobot(robot.id, { ...f, serialNo: f.serialNo.trim().toUpperCase() }); onSaved(); }
    catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); setBusy(false); }
  }

  return (
    <Modal title={robot.serialNo} sub={robot.tenant ? `${robot.tenant.name}${robot.site ? ' · ' + robot.site.name : ''}` : 'In stock'} onClose={onClose} wide>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="auth-row">
          <Field id="e-serial" label="Serial number" icon="key" value={f.serialNo} onChange={up('serialNo')} error={errs.serialNo} />
          <Field id="e-name" label={<>Nickname <em>optional</em></>} icon="robot" placeholder="Lobby bot" value={f.name} onChange={up('name')} />
        </div>
        <div className="auth-row">
          <Field id="e-model" label="Model" icon="key" value={f.model} onChange={up('model')} />
          <Field id="e-keenon" label={<>Keenon device ID <em>optional</em></>} icon="plug" value={f.keenonDeviceId} onChange={up('keenonDeviceId')} error={errs.keenonDeviceId}
            hint="Links this robot to its live data once the Keenon API is connected." />
        </div>
        <div className="auth-row">
          <DateField id="e-bought" label="Purchase date" value={f.purchaseDate} onChange={up('purchaseDate')} />
          <DateField id="e-warranty" label="Warranty until" value={f.warrantyUntil} onChange={up('warrantyUntil')} />
        </div>
        <div className="auth-row">
          <SelectField id="e-status" label="Status" value={f.status} onChange={up('status')} options={Object.entries(ROBOT_STATUS)} />
          <Field id="e-notes" label={<>Notes <em>optional</em></>} icon="note" value={f.notes} onChange={up('notes')} />
        </div>
        {f.status === 'RETIRED' && robot.tenantId && <p className="anote warn">Retired robots stay with their tenant until you take them back to stock.</p>}
        <div className="aform-acts">
          <button type="button" className="btn danger aleft" disabled={!!robot.tenantId} title={robot.tenantId ? 'Take the robot back to stock before deleting it' : undefined} onClick={onDelete}>Delete</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Saving…' : 'Save robot'}</button>
        </div>
      </form>
      {history?.length ? (
        <div className="ahist">
          <h4>History</h4>
          <ul>{history.map((h) => (
            <li key={h.id}><b>{ROBOT_ACTION[h.action]}</b> {h.action.endsWith('SITE') ? h.site?.name : h.tenant?.name}<small>{fmtDateTime(h.createdAt)}{h.byUser ? ` · ${h.byUser.name}` : ''}</small></li>
          ))}</ul>
        </div>
      ) : null}
    </Modal>
  );
}
