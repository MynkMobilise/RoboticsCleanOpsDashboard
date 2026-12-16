// Super admin: one tenant's details and its users (add, change role, deactivate, reset password).

import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { adminApi } from '../../admin/adminApi.js';
import { useAdmin, usePage } from '../../admin/AdminLayout.jsx';
import { AccessChoice, AccessNotice, ConfirmDelete, Modal, MoreMenu, RobotStatusBadge, RoleBadge, SelectField, StatusBadge, fieldErrors, fmtDate, fmtDateTime, initials, makePassword } from '../../admin/ui.jsx';
import { Field, FormError, isEmail } from '../../auth/AuthShell.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Card, Icon } from '../../components/ui.jsx';
import { CODE_RE, FLEET_SIZES, PHONE_RE, ROLE_LABEL, fleetLabel } from '../../domain/tenancy.js';
import { ContractStateBadge, daysText } from './Contracts.jsx';
import { AuditTable } from '../../admin/AuditTable.jsx';

export function TenantDetail() {
  const { tenantId } = useParams();
  const { state } = useLocation();
  const nav = useNavigate();
  const { toast } = useAdmin();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [dlg, setDlg] = useState(null); // { kind: 'edit' | 'status' | 'add' | 'password', user? }
  const [rowBusy, setRowBusy] = useState(0);
  const [creds, setCreds] = useState(state?.created || null);
  const [emailsKey, setEmailsKey] = useState(0);
  usePage(data?.tenant.name || 'Tenant', data ? `Workspace ${data.tenant.code} · ${data.users.length} user${data.users.length === 1 ? '' : 's'}` : '');

  const reload = useCallback(() => adminApi.getTenant(tenantId).then((d) => { setData(d); setErr(''); }, (e) => setErr(e.message)), [tenantId]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { if (state?.created) nav('.', { replace: true, state: null }); }, [state, nav]);

  if (err && !data) {
    return <Card title="Tenant not available" sub={err}><Link to="/admin/tenants" className="btn">Back to all tenants</Link></Card>;
  }
  if (!data) return <p className="amuted">Loading tenant…</p>;
  const { tenant: t, users } = data;
  const close = () => setDlg(null);

  async function patchUser(u, body, okMsg) {
    setRowBusy(u.id);
    try {
      await adminApi.updateUser(t.id, u.id, body);
      await reload();
      toast(okMsg);
    } catch (e) {
      toast(e.message);
    } finally {
      setRowBusy(0);
    }
  }

  const activeAdmins = users.filter((u) => u.role === 'TENANT_ADMIN' && u.status === 'ACTIVE').length;
  const lastAdmin = (u) => u.role === 'TENANT_ADMIN' && u.status === 'ACTIVE' && activeAdmins === 1;
  const LAST = 'This is the only active tenant admin. Make another user admin first.';

  async function sendLink(u) {
    setRowBusy(u.id);
    try {
      const { invite } = await adminApi.emailLink(t.id, u.id);
      setCreds({ invite, email: u.email });
      toast(invite.status === 'SENT' ? `Email sent to ${u.email}` : 'Email not sent. Copy the link instead.');
      setEmailsKey((k) => k + 1);
      await reload();
    } catch (e) {
      toast(e.message);
    } finally {
      setRowBusy(0);
    }
  }

  const cols = [
    { h: 'User', f: (u) => <div className="auser"><span className="av">{initials(u.name)}</span><div className="acell"><b>{u.name}</b><small>{u.email}</small></div></div> },
    { h: 'Phone', f: (u) => u.phone || '—' },
    { h: 'Role', f: (u) => <RoleBadge r={u.role} /> },
    { h: 'Status', f: (u) => (u.hasPassword || u.status !== 'ACTIVE' ? <StatusBadge s={u.status} /> : <span className="abadge s-invited" title="Has not set a password yet">Invite pending</span>) },
    { h: 'Last sign-in', f: (u) => fmtDateTime(u.lastLoginAt) },
    { h: 'Added', f: (u) => fmtDate(u.createdAt) },
    { h: 'Actions', f: (u) => (
      <div className="aacts" aria-busy={rowBusy === u.id}>
        <button className="btn sm" disabled={!!rowBusy} onClick={() => setDlg({ kind: 'editUser', user: u })}>Edit</button>
        {u.role === 'TENANT_ADMIN'
          ? <button className="btn sm" disabled={!!rowBusy || lastAdmin(u)} title={lastAdmin(u) ? LAST : undefined} onClick={() => patchUser(u, { role: 'TENANT_USER' }, `${u.name} is now a user`)}>Make user</button>
          : <button className="btn sm" disabled={!!rowBusy || u.status !== 'ACTIVE'} onClick={() => patchUser(u, { role: 'TENANT_ADMIN' }, `${u.name} is now a tenant admin`)}>Make admin</button>}
        <MoreMenu label={`More actions for ${u.name}`} items={[
          [u.hasPassword ? 'Email reset link' : 'Resend invite', () => sendLink(u), { disabled: !!rowBusy || u.status !== 'ACTIVE' }],
          ['Set password', () => setDlg({ kind: 'password', user: u }), { disabled: !!rowBusy }],
          u.status === 'ACTIVE'
            ? ['Deactivate', () => patchUser(u, { status: 'INACTIVE' }, `${u.name} can no longer sign in`), { disabled: !!rowBusy || lastAdmin(u), title: lastAdmin(u) ? LAST : undefined }]
            : ['Activate', () => patchUser(u, { status: 'ACTIVE' }, `${u.name} can sign in again`), { disabled: !!rowBusy }],
          ['Remove user', () => setDlg({ kind: 'removeUser', user: u }), { danger: true, disabled: !!rowBusy || lastAdmin(u), title: lastAdmin(u) ? LAST : undefined }],
        ]} />
      </div>
    ) },
  ];


  return (
    <>
      <Link to="/admin/tenants" className="aback"><Icon n="back" />All tenants</Link>

      {creds && <AccessNotice n={creds} onClose={() => setCreds(null)} toast={toast} />}

      <Card title="Organisation" sub={`Created ${fmtDate(t.createdAt)}${t.createdBy ? ' by ' + t.createdBy.name : ''}`}
        extra={(
          <div className="aacts">
            <StatusBadge s={t.status} />
            <button className="btn" onClick={() => setDlg({ kind: 'edit' })}><Icon n="pencil" />Edit details</button>
            <button className={'btn' + (t.status === 'ACTIVE' ? ' danger' : '')} onClick={() => setDlg({ kind: 'status' })}>
              {t.status === 'ACTIVE' ? 'Suspend tenant' : 'Reactivate tenant'}
            </button>
            <MoreMenu label="More tenant actions" items={[['Delete tenant…', () => setDlg({ kind: 'deleteTenant' }), { danger: true }]]} />
          </div>
        )}>
        {t.status === 'SUSPENDED' && <div className="auth-err"><span>This tenant is suspended. None of its users can sign in.</span></div>}
        <div className="kv">
          <div><span>Workspace ID</span><b><code className="mono">{t.code}</code></b></div>
          <div><span>Tenant ID</span><b>{t.id}</b></div>
          <div><span>Contact email</span><b>{t.contactEmail || '—'}</b></div>
          <div><span>Contact phone</span><b>{t.contactPhone || '—'}</b></div>
          <div><span>City</span><b>{t.city || '—'}</b></div>
          <div><span>Address</span><b>{t.address || '—'}</b></div>
          <div><span>Fleet size</span><b>{fleetLabel(t.fleetSize)}</b></div>
          <div><span>Users</span><b>{t.activeUserCount} active of {t.userCount}</b></div>
          <div><span>Robots</span><b>{t.robotCount ?? 0} at {t.siteCount ?? 0} site{t.siteCount === 1 ? '' : 's'}</b></div>
        </div>
      </Card>

      <Card title="Users" sub={`${activeAdmins} active tenant admin${activeAdmins === 1 ? '' : 's'}. A tenant always keeps at least one.`}
        extra={<button className="btn pri" onClick={() => setDlg({ kind: 'add' })}><Icon n="plus" />Add user</button>}>
        <DataTable cols={cols} rows={users} className="atable" />
      </Card>

      <TenantRobots t={t} toast={toast} onChange={reload} />

      <TenantContracts t={t} />

      <TenantActivity t={t} />

      <RecentEmails tenantId={t.id} refresh={emailsKey + (creds ? 1 : 0)} />

      {dlg?.kind === 'edit' && <EditTenant t={t} onClose={close} onSaved={(d) => { setData(d); close(); toast('Tenant details saved'); }} />}
      {dlg?.kind === 'status' && <ToggleStatus t={t} onClose={close} onSaved={(d) => { setData(d); close(); toast(d.tenant.status === 'ACTIVE' ? 'Tenant reactivated' : 'Tenant suspended'); }} />}
      {dlg?.kind === 'add' && <AddUser t={t} onClose={close} onSaved={async (u, pw, invite) => { await reload(); close(); setCreds(invite ? { invite, email: u.email, title: `${u.name} added.` } : { title: `${u.name} added. Share these sign-in details with them.`, email: u.email, password: pw }); setEmailsKey((k) => k + 1); toast(`${u.name} added`); }} />}
      {dlg?.kind === 'editUser' && <EditUser t={t} u={dlg.user} onClose={close} onSaved={async (u) => { close(); await reload(); toast(`${u.name} saved`); }} />}
      {dlg?.kind === 'removeUser' && (
        <ConfirmDelete title={`Remove ${dlg.user.name}?`} sub={dlg.user.email} action="Remove user" onClose={close}
          onConfirm={async () => { await adminApi.deleteUser(t.id, dlg.user.id); close(); await reload(); setEmailsKey((k) => k + 1); toast(`${dlg.user.name} removed`); }}>
          They lose access right away and are removed from {t.name}. Emails already sent stay in the log. To keep the account but block sign-in, use Deactivate instead.
        </ConfirmDelete>
      )}
      {dlg?.kind === 'deleteTenant' && (
        <ConfirmDelete title={`Delete ${t.name}?`} sub="This cannot be undone" action="Delete tenant" typeToConfirm={t.code} onClose={close}
          onConfirm={async (code) => { await adminApi.deleteTenant(t.id, code); toast(`${t.name} deleted`); nav('/admin/tenants', { replace: true }); }}>
          {t.robotCount
            ? <>This tenant still has <b>{t.robotCount} robot{t.robotCount > 1 ? 's' : ''}</b>. Take them back to stock in the Robots section first.</>
            : <>Deletes the tenant, its {t.userCount} user{t.userCount === 1 ? '' : 's'} and {t.siteCount ?? 0} site{t.siteCount === 1 ? '' : 's'}. Robot and email history is kept. To only block access, suspend the tenant instead.</>}
        </ConfirmDelete>
      )}
      {dlg?.kind === 'password' && <ResetPassword t={t} u={dlg.user} onClose={close} onSaved={async (pw) => { close(); setCreds({ title: `Password set for ${dlg.user.name}. Share the new sign-in details with them.`, email: dlg.user.email, password: pw }); await reload(); toast('Password set'); }} />}
    </>
  );
}

function EditTenant({ t, onClose, onSaved }) {
  const [f, setF] = useState({ name: t.name, code: t.code, contactEmail: t.contactEmail || '', contactPhone: t.contactPhone || '', city: t.city || '', address: t.address || '', fleetSize: t.fleetSize || '' });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (f.name.trim().length < 2) e.name = 'Enter the organisation’s name.';
    if (!CODE_RE.test(f.code)) e.code = 'Use 3–32 lowercase letters, numbers or dashes.';
    if (f.contactEmail && !isEmail(f.contactEmail)) e.contactEmail = 'Enter a valid email, or leave it blank.';
    if (f.contactPhone && !PHONE_RE.test(f.contactPhone.trim())) e.contactPhone = 'Enter a valid phone number, or leave it blank.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setFormErr('');
    try {
      onSaved(await adminApi.updateTenant(t.id, { ...f, name: f.name.trim(), contactEmail: f.contactEmail.trim().toLowerCase() }));
    } catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); setBusy(false); }
  }

  return (
    <Modal title="Edit tenant" sub={t.name} onClose={onClose} wide>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="auth-row">
          <Field id="e-name" label="Organisation name" icon="org" value={f.name} onChange={up('name')} error={errs.name} />
          <Field id="e-code" label="Workspace ID" icon="key" value={f.code} error={errs.code}
            onChange={(e) => setF((p) => ({ ...p, code: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32) }))} />
        </div>
        <div className="auth-row">
          <Field id="e-email" label="Contact email" icon="mail" type="email" value={f.contactEmail} onChange={up('contactEmail')} error={errs.contactEmail} />
          <Field id="e-phone" label="Contact phone" icon="phone" type="tel" value={f.contactPhone} onChange={up('contactPhone')} error={errs.contactPhone} />
        </div>
        <div className="auth-row">
          <Field id="e-city" label="City" icon="org" value={f.city} onChange={up('city')} />
          <SelectField id="e-fleet" label="Fleet size" value={f.fleetSize} onChange={up('fleetSize')} options={[['', 'Not set'], ...FLEET_SIZES]} />
        </div>
        <Field id="e-address" label="Address" icon="org" value={f.address} onChange={up('address')} />
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ToggleStatus({ t, onClose, onSaved }) {
  const suspend = t.status === 'ACTIVE';
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function go() {
    setBusy(true);
    try { onSaved(await adminApi.updateTenant(t.id, { status: suspend ? 'SUSPENDED' : 'ACTIVE' })); } catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal title={suspend ? 'Suspend tenant?' : 'Reactivate tenant?'} sub={t.name} onClose={onClose}>
      <FormError msg={err} />
      <p className="anote">{suspend
        ? `All ${t.userCount} users of ${t.name} will be signed out and blocked from signing in. Their data is kept, and you can reactivate the tenant at any time.`
        : `Users of ${t.name} who are active will be able to sign in again.`}</p>
      <div className="aform-acts">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className={'btn ' + (suspend ? 'danger solid' : 'pri')} disabled={busy} onClick={go}>{busy ? 'Saving…' : suspend ? 'Suspend tenant' : 'Reactivate tenant'}</button>
      </div>
    </Modal>
  );
}

function AddUser({ t, onClose, onSaved }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', role: 'TENANT_USER', password: '', access: 'invite' });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (f.name.trim().length < 2) e.name = 'Enter the user’s full name.';
    if (!isEmail(f.email)) e.email = 'Enter a valid email. The user signs in with it.';
    if (f.phone && !PHONE_RE.test(f.phone.trim())) e.phone = 'Enter a valid phone number, or leave it blank.';
    const invite = f.access === 'invite';
    if (!invite && f.password.length < 8) e.password = 'Use at least 8 characters.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setFormErr('');
    try {
      const r = await adminApi.addUser(t.id, { name: f.name.trim(), email: f.email.trim().toLowerCase(), phone: f.phone.trim(), role: f.role,
        sendInvite: invite, password: invite ? '' : f.password });
      await onSaved(r.user, f.password, r.invite);
    } catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); setBusy(false); }
  }

  return (
    <Modal title="Add user" sub={`To ${t.name}`} onClose={onClose} wide>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="auth-row">
          <Field id="u-name" label="Full name" icon="user" placeholder="Ravi Kumar" value={f.name} onChange={up('name')} error={errs.name} autoComplete="off" />
          <Field id="u-email" label="Email (sign-in)" icon="mail" type="email" placeholder="ravi@company.com" value={f.email} onChange={up('email')} error={errs.email} autoComplete="off" />
        </div>
        <div className="auth-row">
          <Field id="u-phone" label={<>Phone <em>optional</em></>} icon="phone" type="tel" value={f.phone} onChange={up('phone')} error={errs.phone} />
          <SelectField id="u-role" label="Role" value={f.role} onChange={up('role')} options={[['TENANT_USER', ROLE_LABEL.TENANT_USER], ['TENANT_ADMIN', ROLE_LABEL.TENANT_ADMIN]]} />
        </div>
        <AccessChoice value={f.access} onChange={(access) => setF((p) => ({ ...p, access, password: access === 'password' && !p.password ? makePassword() : p.password }))} />
        {f.access === 'password' && (
          <Field id="u-pw" label="Temporary password" icon="lock" type="text" value={f.password} onChange={up('password')} error={errs.password} autoComplete="new-password"
            hint="You will see it again after saving, to share with the user."
            right={<button type="button" className="auth-link" onClick={() => setF((p) => ({ ...p, password: makePassword() }))}>Generate new</button>} />
        )}
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Adding…' : 'Add user'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ResetPassword({ t, u, onClose, onSaved }) {
  const [pw, setPw] = useState(makePassword());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ev) {
    ev.preventDefault();
    if (pw.length < 8) { setErr('Use at least 8 characters.'); return; }
    setBusy(true);
    try { await adminApi.updateUser(t.id, u.id, { password: pw }); onSaved(pw); } catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal title="Set password" sub={`${u.name} · ${u.email}`} onClose={onClose}>
      <p className="anote">Sets a temporary password you share yourself. To let them choose their own, use “{u.hasPassword ? 'Email reset link' : 'Resend invite'}” instead.</p>
      <form className="auth-form" onSubmit={submit} noValidate>
        <Field id="r-pw" label="New temporary password" icon="lock" type="text" value={pw} onChange={(e) => setPw(e.target.value)} error={err}
          right={<button type="button" className="auth-link" onClick={() => setPw(makePassword())}>Generate new</button>} />
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</button>
        </div>
      </form>
    </Modal>
  );
}

const TEMPLATE = { invite: 'Invite', reset: 'Password reset', welcome: 'Welcome', 'password-changed': 'Password changed' };

function RecentEmails({ tenantId, refresh }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { adminApi.listEmails(tenantId).then((d) => setRows(d.emails), () => setRows([])); }, [tenantId, refresh]);
  if (!rows?.length) return null;
  const cols = [
    { h: 'Sent', f: (e) => fmtDateTime(e.createdAt) },
    { h: 'To', f: (e) => e.toEmail },
    { h: 'Email', f: (e) => TEMPLATE[e.template] || e.template },
    { h: 'Result', f: (e) => <span className={'abadge e-' + e.status.toLowerCase()} title={e.error || undefined}>{e.status === 'SENT' ? 'Sent' : e.status === 'FAILED' ? 'Failed' : 'Not sent (email off)'}</span> },
  ];
  return (
    <Card title="Recent emails" sub="Invites and password emails sent to this tenant’s users">
      <DataTable cols={cols} rows={rows} className="atable" />
    </Card>
  );
}

/** The last 10 audit entries for this tenant. Remounts (and reloads) whenever the tenant record changes. */
function TenantActivity({ t }) {
  const load = useCallback((q) => adminApi.listAudit({ ...q, tenant: t.id }), [t.id]);
  return (
    <Card title="Recent activity" sub="The latest changes for this tenant, by Mobilise and by its admins" extra={<Link className="btn" to={`/admin/audit`}>Full audit log</Link>}>
      <AuditTable key={t.updatedAt} load={load} compact />
    </Card>
  );
}

/** The tenant's AMC/CMC contracts, newest end date first. Editing happens on the contracts page. */
function TenantContracts({ t }) {
  const nav = useNavigate();
  const [rows, setRows] = useState(null);
  useEffect(() => { adminApi.listContracts({ tenant: t.id, pageSize: 100 }).then((d) => setRows([...d.contracts].reverse()), () => setRows([])); }, [t.id]);
  if (!rows) return null;
  const cols = [
    { h: 'Contract', f: (c) => <b className="mono-b">{c.contractNo}</b> },
    { h: 'Type', f: (c) => <span className={'atype t-' + c.type.toLowerCase()}>{c.type}</span> },
    { h: 'Valid', f: (c) => <div className="acell"><b>{fmtDate(c.startDate)} – {fmtDate(c.endDate)}</b><small className={c.state === 'EXPIRING' ? 'awarn' : ''}>{daysText(c)}</small></div> },
    { h: 'Robots', n: 1, f: (c) => c.robotCount },
    { h: 'PM visits', n: 1, f: (c) => `${c.pmVisitsDone}/${c.pmVisits}` },
    { h: 'Status', f: (c) => <ContractStateBadge s={c.state} /> },
  ];
  return (
    <Card title="AMC / CMC contracts" sub={rows.length ? 'Select a contract to edit or renew it' : 'No maintenance contract on record yet'}
      extra={<Link className="btn" to={`/admin/contracts?tenant=${t.id}`}>{rows.length ? 'Open in contracts' : 'Add a contract'}</Link>}>
      {rows.length ? <DataTable cols={cols} rows={rows} onRow={(c) => () => nav(`/admin/contracts?tenant=${t.id}&open=${c.id}`)} className="atable" /> : null}
    </Card>
  );
}

function TenantRobots({ t, toast, onChange }) {
  const [data, setData] = useState(null);
  const [giving, setGiving] = useState(false);
  const [busy, setBusy] = useState(0);
  const load = useCallback(() => adminApi.tenantRobots(t.id).then(setData, () => setData({ robots: [], sites: [] })), [t.id]);
  useEffect(() => { load(); }, [load]);
  if (!data) return null;

  async function takeBack(r) {
    setBusy(r.id);
    try { await adminApi.assignRobots([r.id], null); toast(`${r.serialNo} back in stock`); await load(); onChange(); }
    catch (e) { toast(e.message); }
    setBusy(0);
  }
  const cols = [
    { h: 'Robot', f: (r) => <div className="acell"><b className="mono-b">{r.serialNo}</b><small>{r.name || r.model}</small></div> },
    { h: 'Site', f: (r) => r.site?.name || <span className="amuted">Not mapped yet</span> },
    { h: 'Status', f: (r) => <RobotStatusBadge s={r.status} /> },
    { h: 'Given on', f: (r) => fmtDate(r.assignedAt) },
    { h: 'Actions', f: (r) => <button className="btn sm" disabled={!!busy} onClick={() => takeBack(r)}>Take back</button> },
  ];
  const unmapped = data.robots.filter((r) => !r.siteId).length;
  return (
    <Card title="Robots" sub={`${data.robots.length} robot${data.robots.length === 1 ? '' : 's'} · ${data.sites.length} site${data.sites.length === 1 ? '' : 's'} set up by the tenant admin${unmapped ? ` · ${unmapped} not mapped to a site yet` : ''}`}
      extra={(
        <div className="aacts">
          <Link className="btn" to={`/admin/robots?tenant=${t.id}`}>Open in robot master</Link>
          <button className="btn pri" disabled={t.status !== 'ACTIVE'} onClick={() => setGiving(true)}><Icon n="plus" />Give robots</button>
        </div>
      )}>
      <DataTable cols={cols} rows={data.robots} className="atable" />
      {giving && <GiveRobots t={t} onClose={() => setGiving(false)} onSaved={async (n) => { setGiving(false); toast(`${n} robot${n > 1 ? 's' : ''} given to ${t.name}`); await load(); onChange(); }} />}
    </Card>
  );
}

function GiveRobots({ t, onClose, onSaved }) {
  const [stock, setStock] = useState(null);
  const [sel, setSel] = useState(() => new Set());
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { adminApi.listRobots({ tenant: 'none' }).then((d) => setStock(d.robots.filter((r) => r.status !== 'RETIRED')), (e) => setErr(e.message)); }, []);
  const shown = (stock || []).filter((r) => !q || r.serialNo.includes(q.trim().toUpperCase()));
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function go() {
    setBusy(true);
    try { const r = await adminApi.assignRobots([...sel], t.id); await onSaved(r.changed); } catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal title="Give robots" sub={`From stock to ${t.name}`} onClose={onClose} wide>
      <FormError msg={err} />
      {!stock ? <p className="amuted">Loading robots in stock…</p> : !stock.length ? (
        <p className="anote">No robots in stock. Add them in the <Link to="/admin/robots">robot master</Link> first.</p>
      ) : (
        <>
          <div className="atools">
            <label className="asearch"><Icon n="target" /><input type="search" placeholder="Filter by serial number" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter robots" /></label>
            <button className="btn sm" onClick={() => setSel(new Set(shown.map((r) => r.id)))}>Select all {shown.length}</button>
          </div>
          <div className="apick">
            {shown.map((r) => (
              <label key={r.id} className={sel.has(r.id) ? 'on' : ''}>
                <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />
                <span><b className="mono-b">{r.serialNo}</b><small>{r.model}{r.warrantyUntil ? ` · warranty to ${fmtDate(r.warrantyUntil)}` : ''}</small></span>
              </label>
            ))}
          </div>
        </>
      )}
      <div className="aform-acts">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn pri" disabled={busy || !sel.size} onClick={go}>{busy ? 'Saving…' : `Give ${sel.size || ''} robot${sel.size === 1 ? '' : 's'}`}</button>
      </div>
    </Modal>
  );
}

function EditUser({ t, u, onClose, onSaved }) {
  const [f, setF] = useState({ name: u.name, email: u.email, phone: u.phone || '' });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (f.name.trim().length < 2) e.name = 'Enter the user’s full name.';
    if (!isEmail(f.email)) e.email = 'Enter a valid email.';
    if (f.phone && !PHONE_RE.test(f.phone.trim())) e.phone = 'Enter a valid phone number, or leave it blank.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setFormErr('');
    try {
      const { user } = await adminApi.updateUser(t.id, u.id, { name: f.name.trim(), email: f.email.trim().toLowerCase(), phone: f.phone.trim() });
      await onSaved(user);
    } catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); setBusy(false); }
  }
  const emailChanged = f.email.trim().toLowerCase() !== u.email;
  return (
    <Modal title="Edit user" sub={`${t.name} · ${ROLE_LABEL[u.role]}`} onClose={onClose}>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <Field id="eu-name" label="Full name" icon="user" value={f.name} onChange={up('name')} error={errs.name} />
        <Field id="eu-email" label="Email (sign-in)" icon="mail" type="email" value={f.email} onChange={up('email')} error={errs.email}
          hint={emailChanged ? 'They will sign in with the new email from now on.' : undefined} />
        <Field id="eu-phone" label={<>Phone <em>optional</em></>} icon="phone" type="tel" value={f.phone} onChange={up('phone')} error={errs.phone} />
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Saving…' : 'Save user'}</button>
        </div>
      </form>
    </Modal>
  );
}
