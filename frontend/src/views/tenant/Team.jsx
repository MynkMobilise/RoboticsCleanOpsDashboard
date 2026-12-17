// Tenant admin: the people in their organisation. Invite users, resend links, change roles, deactivate and remove.
// Same rules as the backend (backend/src/lib/tenantUsers.js): one active tenant admin always remains,
// and you cannot demote, deactivate or remove yourself.

import { useCallback, useEffect, useState } from 'react';
import { tenantApi } from '../../tenant/tenantApi.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useDash } from '../../state/DashboardContext.jsx';
import { AccessChoice, AccessNotice, ConfirmDelete, Modal, MoreMenu, RoleBadge, SelectField, StatusBadge, fieldErrors, fmtDateTime, initials, makePassword } from '../../admin/ui.jsx';
import { Field, FormError, isEmail } from '../../auth/AuthShell.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Card, Icon } from '../../components/ui.jsx';
import { PHONE_RE, ROLE_LABEL } from '../../domain/tenancy.js';

const ROLES = [['TENANT_USER', ROLE_LABEL.TENANT_USER], ['TENANT_ADMIN', ROLE_LABEL.TENANT_ADMIN]];
const LAST = 'Your organisation needs at least one active tenant admin.';

export function Team() {
  const { session } = useAuth();
  const { toast } = useDash();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [dlg, setDlg] = useState(null);
  const [notice, setNotice] = useState(null);
  const isAdmin = session.user.role === 'TENANT_ADMIN';
  const reload = useCallback(() => tenantApi.listTeam().then((d) => { setData(d); setErr(''); }, (e) => setErr(e.message)), []);
  useEffect(() => { if (isAdmin) reload(); }, [reload, isAdmin]);
  const close = () => setDlg(null);

  if (!isAdmin) {
    return <Card title="Team" sub="Only your tenant admin can manage the team"><p className="amuted">Ask your tenant admin to add people or change roles.</p></Card>;
  }

  async function act(fn, msg) {
    try { await fn(); await reload(); if (msg) toast(msg); } catch (e) { toast(e.message); }
  }

  const users = data?.users || [];
  const activeAdmins = users.filter((u) => u.role === 'TENANT_ADMIN' && u.status === 'ACTIVE').length;
  const lastAdmin = (u) => u.role === 'TENANT_ADMIN' && u.status === 'ACTIVE' && activeAdmins === 1;
  const pending = users.filter((u) => !u.hasPassword && u.status === 'ACTIVE').length;

  const cols = [
    { h: 'Name', f: (u) => (
      <div className="auser"><span className="av">{initials(u.name)}</span>
        <div className="acell"><b>{u.name}{u.id === data.meId ? <em> (you)</em> : null}</b><small>{u.email}</small></div></div>
    ) },
    { h: 'Role', f: (u) => <RoleBadge r={u.role} /> },
    { h: 'Phone', f: (u) => u.phone || '—' },
    { h: 'Status', f: (u) => (u.hasPassword || u.status !== 'ACTIVE' ? <StatusBadge s={u.status} /> : <span className="abadge s-invited" title="Has not set a password yet">Invite pending</span>) },
    { h: 'Last sign-in', f: (u) => fmtDateTime(u.lastLoginAt) },
    { h: 'Actions', key: 'acts', f: (u) => {
      const me = u.id === data.meId;
      return (
        <div className="aacts">
          <button className="btn sm" onClick={() => setDlg({ kind: 'edit', u })}><Icon n="pencil" />Edit</button>
          <MoreMenu label={`More actions for ${u.name}`} items={[
            [u.hasPassword ? 'Email a password reset link' : 'Resend invite', () => act(async () => { const r = await tenantApi.emailTeamLink(u.id); setNotice({ invite: r.invite, email: u.email }); }), { disabled: u.status !== 'ACTIVE' }],
            u.role === 'TENANT_ADMIN'
              ? ['Make user', () => act(() => tenantApi.updateTeamUser(u.id, { role: 'TENANT_USER' }), `${u.name} is now a user`), { disabled: me || lastAdmin(u) }]
              : ['Make tenant admin', () => act(() => tenantApi.updateTeamUser(u.id, { role: 'TENANT_ADMIN' }), `${u.name} is now a tenant admin`), { disabled: u.status !== 'ACTIVE' }],
            ...(me ? [] : [['Set a temporary password…', () => setDlg({ kind: 'password', u })]]),
            u.status === 'ACTIVE'
              ? ['Deactivate', () => act(() => tenantApi.updateTeamUser(u.id, { status: 'INACTIVE' }), `${u.name} deactivated`), { disabled: me || lastAdmin(u) }]
              : ['Activate', () => act(() => tenantApi.updateTeamUser(u.id, { status: 'ACTIVE' }), `${u.name} activated`)],
            ['Remove…', () => setDlg({ kind: 'remove', u }), { danger: true, disabled: me || lastAdmin(u) }],
          ]} />
        </div>
      );
    } },
  ];

  return (
    <>
      {notice && <AccessNotice n={notice} toast={toast} onClose={() => setNotice(null)} />}
      <Card title="Team" sub={data ? `${users.length} ${users.length === 1 ? 'person' : 'people'} · ${activeAdmins} tenant admin${activeAdmins === 1 ? '' : 's'}${pending ? ` · ${pending} invite${pending === 1 ? '' : 's'} pending` : ''}` : ''}
        extra={<button className="btn pri" onClick={() => setDlg({ kind: 'add' })}><Icon n="plus" />Add person</button>}>
        {err && <div className="auth-err" role="alert"><span>{err}</span></div>}
        {!data && !err ? <p className="amuted">Loading…</p> : null}
        {data && <DataTable cols={cols} rows={users} className="atable" />}
        <p className="anote">Tenant admins can manage sites, robots and the team. Users can see the dashboard, reports and contracts. {LAST}</p>
      </Card>

      {dlg?.kind === 'add' && <AddPerson onClose={close} onSaved={async (u, pw, invite) => { close(); await reload(); setNotice(invite ? { invite, email: u.email, title: `${u.name} added.` } : { title: `${u.name} added. Share these sign-in details with them.`, email: u.email, password: pw }); toast(`${u.name} added`); }} />}
      {dlg?.kind === 'edit' && <EditPerson u={dlg.u} me={dlg.u.id === data.meId} lastAdmin={lastAdmin(dlg.u)} onClose={close} onSaved={async (u) => { close(); await reload(); toast(`${u.name} saved`); }} />}
      {dlg?.kind === 'password' && <TempPassword u={dlg.u} onClose={close} onSaved={(pw) => { close(); setNotice({ title: `New temporary password for ${dlg.u.name}. They are signed out everywhere.`, email: dlg.u.email, password: pw }); toast('Password set'); }} />}
      {dlg?.kind === 'remove' && (
        <ConfirmDelete title={`Remove ${dlg.u.name}?`} sub={dlg.u.email} action="Remove" onClose={close}
          onConfirm={async () => { await tenantApi.deleteTeamUser(dlg.u.id); close(); await reload(); toast(`${dlg.u.name} removed`); }}>
          They lose access straight away and their account is deleted. The activity log keeps their name.
          To block access for now but keep the account, deactivate them instead.
        </ConfirmDelete>
      )}
    </>
  );
}

function usePersonForm(init) {
  const [f, setF] = useState(init);
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const check = (extra = {}) => {
    const e = { ...extra };
    if (f.name.trim().length < 2) e.name = 'Enter their full name.';
    if (!isEmail(f.email)) e.email = 'Enter a valid email. They sign in with it.';
    if (f.phone && !PHONE_RE.test(f.phone.trim())) e.phone = 'Enter a valid phone number, or leave it blank.';
    setErrs(e);
    return !Object.keys(e).length;
  };
  const run = async (fn) => {
    setBusy(true); setFormErr('');
    try { await fn(); } catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); setBusy(false); }
  };
  return { f, setF, up, errs, formErr, busy, check, run };
}

function AddPerson({ onClose, onSaved }) {
  const { f, setF, up, errs, formErr, busy, check, run } = usePersonForm({ name: '', email: '', phone: '', role: 'TENANT_USER', password: '', access: 'invite' });
  const invite = f.access === 'invite';
  function submit(ev) {
    ev.preventDefault();
    if (!check(!invite && f.password.length < 8 ? { password: 'Use at least 8 characters.' } : {})) return;
    run(async () => {
      const r = await tenantApi.addTeamUser({ name: f.name.trim(), email: f.email.trim().toLowerCase(), phone: f.phone.trim(), role: f.role, sendInvite: invite, password: invite ? '' : f.password });
      await onSaved(r.user, f.password, r.invite);
    });
  }
  return (
    <Modal title="Add a person" sub="They sign in with their email" onClose={onClose} wide>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="auth-row">
          <Field id="t-name" label="Full name" icon="user" placeholder="Neha Gupta" value={f.name} onChange={up('name')} error={errs.name} autoComplete="off" />
          <Field id="t-email" label="Email (sign-in)" icon="mail" type="email" placeholder="neha@yourcompany.com" value={f.email} onChange={up('email')} error={errs.email} autoComplete="off" />
        </div>
        <div className="auth-row">
          <Field id="t-phone" label={<>Phone <em>optional</em></>} icon="phone" type="tel" value={f.phone} onChange={up('phone')} error={errs.phone} />
          <SelectField id="t-role" label="Role" value={f.role} onChange={up('role')} options={ROLES} />
        </div>
        <AccessChoice value={f.access} onChange={(access) => setF((p) => ({ ...p, access, password: access === 'password' && !p.password ? makePassword() : p.password }))} />
        {!invite && (
          <Field id="t-pw" label="Temporary password" icon="lock" type="text" value={f.password} onChange={up('password')} error={errs.password} autoComplete="new-password"
            hint="You will see it again after saving, to share with them."
            right={<button type="button" className="auth-link" onClick={() => setF((p) => ({ ...p, password: makePassword() }))}>Generate new</button>} />
        )}
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Adding…' : 'Add person'}</button>
        </div>
      </form>
    </Modal>
  );
}

function EditPerson({ u, me, lastAdmin, onClose, onSaved }) {
  const { f, up, errs, formErr, busy, check, run } = usePersonForm({ name: u.name, email: u.email, phone: u.phone || '', role: u.role });
  function submit(ev) {
    ev.preventDefault();
    if (!check()) return;
    run(async () => {
      const r = await tenantApi.updateTeamUser(u.id, { name: f.name.trim(), email: f.email.trim().toLowerCase(), phone: f.phone.trim(), ...(f.role !== u.role ? { role: f.role } : {}) });
      await onSaved(r.user);
    });
  }
  const lockRole = me || lastAdmin;
  return (
    <Modal title={me ? 'Edit your details' : 'Edit person'} sub={u.email} onClose={onClose}>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <Field id="te-name" label="Full name" icon="user" value={f.name} onChange={up('name')} error={errs.name} />
        <Field id="te-email" label="Email (sign-in)" icon="mail" type="email" value={f.email} onChange={up('email')} error={errs.email}
          hint={f.email.trim().toLowerCase() !== u.email ? 'They will sign in with the new email from now on.' : undefined} />
        <Field id="te-phone" label={<>Phone <em>optional</em></>} icon="phone" type="tel" value={f.phone} onChange={up('phone')} error={errs.phone} />
        {lockRole
          ? <p className="anote">Role: {ROLE_LABEL[u.role]}. {me ? 'Another tenant admin can change your role.' : LAST}</p>
          : <SelectField id="te-role" label="Role" value={f.role} onChange={up('role')} options={ROLES} />}
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}

function TempPassword({ u, onClose, onSaved }) {
  const [pw, setPw] = useState(makePassword);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ev) {
    ev.preventDefault();
    if (pw.length < 8) { setErr('Use at least 8 characters.'); return; }
    setBusy(true);
    try { await tenantApi.updateTeamUser(u.id, { password: pw }); onSaved(pw); } catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal title="Set a temporary password" sub={`${u.name} · signs them out on every device`} onClose={onClose}>
      <form className="auth-form" onSubmit={submit} noValidate>
        <Field id="tp-pw" label="Temporary password" icon="lock" type="text" value={pw} onChange={(e) => setPw(e.target.value)} error={err} autoComplete="new-password"
          right={<button type="button" className="auth-link" onClick={() => setPw(makePassword())}>Generate new</button>} />
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</button>
        </div>
      </form>
    </Modal>
  );
}
