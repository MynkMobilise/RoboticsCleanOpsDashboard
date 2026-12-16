// Super admin: the Mobilise staff who can use this console. Any super admin can add, edit or remove another.
// You cannot deactivate or remove yourself, and at least one active super admin always remains.

import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../../admin/adminApi.js';
import { useAdmin, usePage } from '../../admin/AdminLayout.jsx';
import { AccessChoice, AccessNotice, ConfirmDelete, Modal, MoreMenu, StatusBadge, fieldErrors, fmtDateTime, initials, makePassword } from '../../admin/ui.jsx';
import { Field, FormError, isEmail } from '../../auth/AuthShell.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Card, Icon } from '../../components/ui.jsx';
import { PHONE_RE } from '../../domain/tenancy.js';

export function SuperAdmins() {
  usePage('Super admins', 'Mobilise staff who can manage tenants, robots and contracts');
  const { toast } = useAdmin();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [dlg, setDlg] = useState(null);
  const [notice, setNotice] = useState(null);
  const reload = useCallback(() => adminApi.listSuperAdmins().then((d) => { setData(d); setErr(''); }, (e) => setErr(e.message)), []);
  useEffect(() => { reload(); }, [reload]);
  const close = () => setDlg(null);

  async function act(fn, msg) {
    try { await fn(); await reload(); if (msg) toast(msg); } catch (e) { toast(e.message); }
  }

  const users = data?.users || [];
  const active = users.filter((u) => u.status === 'ACTIVE').length;
  const cols = [
    { h: 'Name', f: (u) => (
      <div className="auser"><span className="av">{initials(u.name)}</span>
        <div className="acell"><b>{u.name}{u.id === data.meId ? <em> (you)</em> : null}</b><small>{u.email}</small></div></div>
    ) },
    { h: 'Phone', f: (u) => u.phone || '—' },
    { h: 'Status', f: (u) => (u.hasPassword || u.status !== 'ACTIVE' ? <StatusBadge s={u.status} /> : <span className="abadge s-invited" title="Has not set a password yet">Invite pending</span>) },
    { h: 'Last sign-in', f: (u) => fmtDateTime(u.lastLoginAt) },
    { h: 'Actions', key: 'acts', f: (u) => {
      const me = u.id === data.meId;
      const lastActive = u.status === 'ACTIVE' && active === 1;
      return (
        <div className="aacts">
          <button className="btn sm" onClick={() => setDlg({ kind: 'edit', u })}><Icon n="pencil" />Edit</button>
          <MoreMenu label={`More actions for ${u.name}`} items={[
            [u.hasPassword ? 'Email a password reset link' : 'Resend invite', () => act(async () => { const r = await adminApi.emailSuperAdminLink(u.id); setNotice({ invite: r.invite, email: u.email }); }), { disabled: u.status !== 'ACTIVE' }],
            ['Set a temporary password…', () => setDlg({ kind: 'password', u })],
            u.status === 'ACTIVE'
              ? ['Deactivate', () => act(() => adminApi.updateSuperAdmin(u.id, { status: 'INACTIVE' }), `${u.name} deactivated`), { disabled: me || lastActive }]
              : ['Activate', () => act(() => adminApi.updateSuperAdmin(u.id, { status: 'ACTIVE' }), `${u.name} activated`)],
            ['Remove…', () => setDlg({ kind: 'remove', u }), { danger: true, disabled: me || lastActive }],
          ]} />
        </div>
      );
    } },
  ];

  return (
    <>
      {notice && <AccessNotice n={notice} toast={toast} onClose={() => setNotice(null)} />}
      <Card title="Super admins" sub={data ? `${active} active. You cannot deactivate or remove yourself, and one active super admin always remains.` : ''}
        extra={<button className="btn pri" onClick={() => setDlg({ kind: 'add' })}><Icon n="plus" />Add super admin</button>}>
        {err && <div className="auth-err" role="alert"><span>{err}</span></div>}
        {!data && !err ? <p className="amuted">Loading…</p> : null}
        {data && <DataTable cols={cols} rows={users} className="atable" />}
      </Card>

      {dlg?.kind === 'add' && <AddSuperAdmin onClose={close} onSaved={async (u, pw, invite) => { close(); await reload(); setNotice(invite ? { invite, email: u.email, title: `${u.name} added.` } : { title: `${u.name} added. Share these sign-in details with them (sign in at /admin/login).`, email: u.email, password: pw }); toast(`${u.name} added`); }} />}
      {dlg?.kind === 'edit' && <EditSuperAdmin u={dlg.u} onClose={close} onSaved={async (u) => { close(); await reload(); toast(`${u.name} saved`); }} />}
      {dlg?.kind === 'password' && <SetPassword u={dlg.u} onClose={close} onSaved={async (pw) => { close(); setNotice({ title: `New temporary password for ${dlg.u.name}. They are signed out everywhere.`, email: dlg.u.email, password: pw }); toast('Password set'); }} />}
      {dlg?.kind === 'remove' && (
        <ConfirmDelete title={`Remove ${dlg.u.name}?`} sub={dlg.u.email} action="Remove super admin" onClose={close}
          onConfirm={async () => { await adminApi.deleteSuperAdmin(dlg.u.id); close(); await reload(); toast(`${dlg.u.name} removed`); }}>
          They lose access to the console straight away. Tenants, robots and contracts they created stay as they are, and the audit log keeps their name.
          To block access for now but keep the account, deactivate them instead.
        </ConfirmDelete>
      )}
    </>
  );
}

function AddSuperAdmin({ onClose, onSaved }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', access: 'invite' });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (f.name.trim().length < 2) e.name = 'Enter their full name.';
    if (!isEmail(f.email)) e.email = 'Enter a valid email. They sign in with it.';
    if (f.phone && !PHONE_RE.test(f.phone.trim())) e.phone = 'Enter a valid phone number, or leave it blank.';
    const invite = f.access === 'invite';
    if (!invite && f.password.length < 8) e.password = 'Use at least 8 characters.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setFormErr('');
    try {
      const r = await adminApi.addSuperAdmin({ name: f.name.trim(), email: f.email.trim().toLowerCase(), phone: f.phone.trim(), sendInvite: invite, password: invite ? '' : f.password });
      await onSaved(r.user, f.password, r.invite);
    } catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); setBusy(false); }
  }
  return (
    <Modal title="Add super admin" sub="They get full access to every tenant, robot and contract" onClose={onClose} wide>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="auth-row">
          <Field id="s-name" label="Full name" icon="user" placeholder="Anita Rao" value={f.name} onChange={up('name')} error={errs.name} autoComplete="off" />
          <Field id="s-email" label="Email (sign-in)" icon="mail" type="email" placeholder="anita@mobilise.co.in" value={f.email} onChange={up('email')} error={errs.email} autoComplete="off" />
        </div>
        <Field id="s-phone" label={<>Phone <em>optional</em></>} icon="phone" type="tel" value={f.phone} onChange={up('phone')} error={errs.phone} />
        <AccessChoice value={f.access} onChange={(access) => setF((p) => ({ ...p, access, password: access === 'password' && !p.password ? makePassword() : p.password }))} />
        {f.access === 'password' && (
          <Field id="s-pw" label="Temporary password" icon="lock" type="text" value={f.password} onChange={up('password')} error={errs.password} autoComplete="new-password"
            hint="You will see it again after saving, to share with them."
            right={<button type="button" className="auth-link" onClick={() => setF((p) => ({ ...p, password: makePassword() }))}>Generate new</button>} />
        )}
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Adding…' : 'Add super admin'}</button>
        </div>
      </form>
    </Modal>
  );
}

function EditSuperAdmin({ u, onClose, onSaved }) {
  const [f, setF] = useState({ name: u.name, email: u.email, phone: u.phone || '' });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (f.name.trim().length < 2) e.name = 'Enter their full name.';
    if (!isEmail(f.email)) e.email = 'Enter a valid email.';
    if (f.phone && !PHONE_RE.test(f.phone.trim())) e.phone = 'Enter a valid phone number, or leave it blank.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setFormErr('');
    try { const r = await adminApi.updateSuperAdmin(u.id, { name: f.name.trim(), email: f.email.trim().toLowerCase(), phone: f.phone.trim() }); await onSaved(r.user); }
    catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); setBusy(false); }
  }
  return (
    <Modal title="Edit super admin" sub={u.email} onClose={onClose}>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <Field id="se-name" label="Full name" icon="user" value={f.name} onChange={up('name')} error={errs.name} />
        <Field id="se-email" label="Email (sign-in)" icon="mail" type="email" value={f.email} onChange={up('email')} error={errs.email}
          hint={f.email.trim().toLowerCase() !== u.email ? 'They will sign in with the new email from now on.' : undefined} />
        <Field id="se-phone" label={<>Phone <em>optional</em></>} icon="phone" type="tel" value={f.phone} onChange={up('phone')} error={errs.phone} />
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}

function SetPassword({ u, onClose, onSaved }) {
  const [pw, setPw] = useState(makePassword);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ev) {
    ev.preventDefault();
    if (pw.length < 8) { setErr('Use at least 8 characters.'); return; }
    setBusy(true);
    try { await adminApi.updateSuperAdmin(u.id, { password: pw }); await onSaved(pw); } catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal title="Set a temporary password" sub={`${u.name} · signs them out on every device`} onClose={onClose}>
      <form className="auth-form" onSubmit={submit} noValidate>
        <Field id="sp-pw" label="Temporary password" icon="lock" type="text" value={pw} onChange={(e) => setPw(e.target.value)} error={err} autoComplete="new-password"
          right={<button type="button" className="auth-link" onClick={() => setPw(makePassword())}>Generate new</button>} />
        <div className="aform-acts">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</button>
        </div>
      </form>
    </Modal>
  );
}
