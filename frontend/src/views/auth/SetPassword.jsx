// Landing page for emailed links: accept an invite (first password) or reset a forgotten password.

import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { authApi } from '../../auth/authApi.js';
import { AIcon, AuthShell, Field, FormError, Submit } from '../../auth/AuthShell.jsx';

export function SetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const nav = useNavigate();
  const [info, setInfo] = useState(null);
  const [linkErr, setLinkErr] = useState(token ? '' : 'This link is incomplete. Open it again from your email.');
  const [f, setF] = useState({ password: '', confirm: '' });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    authApi.tokenInfo({ token }).then(setInfo, (e) => setLinkErr(e.message));
  }, [token]);

  async function submit(ev) {
    ev.preventDefault();
    const e = {};
    if (f.password.length < 8) e.password = 'Use at least 8 characters.';
    if (f.confirm !== f.password) e.confirm = 'Passwords do not match.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true); setFormErr('');
    try {
      const r = await authApi.setPassword({ token, password: f.password });
      nav(r.role === 'superadmin' ? '/admin/login' : '/login', { replace: true, state: { email: r.email, notice: 'Your password is set. Sign in with it now.' } });
    } catch (er) { setFormErr(er.message); setBusy(false); }
  }

  const invite = info?.purpose === 'INVITE';
  return (
    <AuthShell title={invite ? 'Accept invite' : 'Set password'}>
      <header className="auth-head">
        {info?.tenant && <span className="auth-badge"><AIcon n="org" />{info.tenant}</span>}
        <h1>{invite ? 'Set up your account' : 'Choose a new password'}</h1>
        <p>{info ? (invite ? `Hi ${info.name}, choose a password for ${info.email} to finish setting up your account.` : `For ${info.email}.`) : linkErr ? '' : 'Checking your link…'}</p>
      </header>
      {linkErr ? (
        <>
          <FormError msg={linkErr} />
          <footer className="auth-foot"><Link to="/forgot-password">Send a new reset link</Link> · <Link to="/login">Sign in</Link></footer>
        </>
      ) : info && (
        <>
          <FormError msg={formErr} />
          <form onSubmit={submit} noValidate className="auth-form">
            <input type="email" autoComplete="username" value={info.email} readOnly hidden />
            <Field id="password" label="New password" icon="lock" type="password" placeholder="At least 8 characters" autoComplete="new-password" autoFocus
              value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} error={errs.password} />
            <Field id="confirm" label="Confirm password" icon="lock" type="password" autoComplete="new-password"
              value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} error={errs.confirm} />
            <Submit busy={busy}>{invite ? 'Set password and continue' : 'Save new password'}</Submit>
          </form>
        </>
      )}
    </AuthShell>
  );
}
