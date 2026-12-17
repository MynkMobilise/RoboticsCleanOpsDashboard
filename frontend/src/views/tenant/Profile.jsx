// My profile, for every signed-in user (tenant admins, tenant users and super admins):
// edit your own name and phone, and change your password. Email and role are changed by an admin.

import { useEffect, useState } from 'react';
import { authApi } from '../../auth/authApi.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { RoleBadge, fieldErrors, fmtDate, fmtDateTime } from '../../admin/ui.jsx';
import { Field, FormError } from '../../auth/AuthShell.jsx';
import { Card, KV } from '../../components/ui.jsx';
import { PHONE_RE } from '../../domain/tenancy.js';

const Ok = ({ msg }) => (msg ? <div className="aok" role="status">{msg}</div> : null);

export function Profile() {
  const { session, refreshSession } = useAuth();
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { authApi.profile().then((r) => setP(r.profile), (e) => setErr(e.message)); }, []);

  return (
    <div className="aprofile">
      <Card title="Your details" sub={session.role === 'superadmin' ? 'Mobilise super admin' : session.tenant?.name}>
        {err && <FormError msg={err} />}
        {!p && !err && <p className="amuted">Loading…</p>}
        {p && <Details p={p} onSaved={(r) => { setP(r.profile); refreshSession(r.session); }} />}
      </Card>
      <Card title="Change password" sub="Other devices are signed out; this one stays signed in">
        <ChangePassword />
      </Card>
    </div>
  );
}

function Details({ p, onSaved }) {
  const [f, setF] = useState({ name: p.name, phone: p.phone || '' });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => { setOk(''); setF((x) => ({ ...x, [k]: e.target.value })); };
  const dirty = f.name.trim() !== p.name || f.phone.trim() !== (p.phone || '');
  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (f.name.trim().length < 2) e.name = 'Enter your full name.';
    if (f.phone && !PHONE_RE.test(f.phone.trim())) e.phone = 'Enter a valid phone number, or leave it blank.';
    setErrs(e); setFormErr('');
    if (Object.keys(e).length) return;
    setBusy(true);
    try { onSaved(await authApi.updateProfile({ name: f.name.trim(), phone: f.phone.trim() })); setOk('Saved.'); }
    catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); }
    setBusy(false);
  }
  return (
    <>
      <KV items={[
        ['Email (sign-in)', p.email],
        ['Role', <RoleBadge key="r" r={p.role} />],
        ...(p.tenant ? [['Organisation', p.tenant.name]] : []),
        ['Last sign-in', fmtDateTime(p.lastLoginAt)],
        ['Member since', fmtDate(p.createdAt)],
      ]} />
      <p className="anote">To change your email or role, ask {p.role === 'SUPER_ADMIN' ? 'another super admin' : 'your tenant admin'}.</p>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <Field id="p-name" label="Full name" icon="user" value={f.name} onChange={up('name')} error={errs.name} autoComplete="name" />
        <Field id="p-phone" label={<>Phone <em>optional</em></>} icon="phone" type="tel" value={f.phone} onChange={up('phone')} error={errs.phone} autoComplete="tel" />
        <Ok msg={ok} />
        <div className="aform-acts">
          <button type="submit" className="btn pri" disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save details'}</button>
        </div>
      </form>
    </>
  );
}

function ChangePassword() {
  const empty = { currentPassword: '', newPassword: '', confirm: '' };
  const [f, setF] = useState(empty);
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => { setOk(''); setF((x) => ({ ...x, [k]: e.target.value })); };
  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (!f.currentPassword) e.currentPassword = 'Enter your current password.';
    if (f.newPassword.length < 8) e.newPassword = 'Use at least 8 characters.';
    else if (f.newPassword === f.currentPassword) e.newPassword = 'Choose a password different from your current one.';
    if (f.confirm !== f.newPassword) e.confirm = 'The two passwords do not match.';
    setErrs(e); setFormErr('');
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await authApi.changePassword({ currentPassword: f.currentPassword, newPassword: f.newPassword });
      setF(empty); setOk('Password changed. You are still signed in here; other devices need the new password.');
    } catch (er) { setErrs(fieldErrors(er)); setFormErr(er.message); }
    setBusy(false);
  }
  return (
    <>
      <FormError msg={formErr} />
      <form className="auth-form" onSubmit={submit} noValidate>
        <Field id="cp-cur" label="Current password" icon="lock" type="password" value={f.currentPassword} onChange={up('currentPassword')} error={errs.currentPassword} autoComplete="current-password" />
        <Field id="cp-new" label="New password" icon="key" type="password" value={f.newPassword} onChange={up('newPassword')} error={errs.newPassword} autoComplete="new-password" hint="At least 8 characters." />
        <Field id="cp-confirm" label="Repeat new password" icon="key" type="password" value={f.confirm} onChange={up('confirm')} error={errs.confirm} autoComplete="new-password" />
        <Ok msg={ok} />
        <div className="aform-acts">
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Changing…' : 'Change password'}</button>
        </div>
      </form>
    </>
  );
}
