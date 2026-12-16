// Sign-in page for both roles. /login is tenant sign-in, /admin/login is Mobilise super admin sign-in.

import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { homeFor, useAuth } from '../../auth/AuthContext.jsx';
import { authMode } from '../../auth/authApi.js';
import { AIcon, AuthShell, Field, FormError, Submit, isEmail } from '../../auth/AuthShell.jsx';

export function Login({ role }) {
  const admin = role === 'superadmin';
  const { loginTenant, loginAdmin } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [f, setF] = useState({ email: loc.state?.email || '', password: '', remember: true });
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [note, setNote] = useState(loc.state?.notice || '');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  function validate() {
    const e = {};
    if (!isEmail(f.email)) e.email = 'Enter a valid email address.';
    if (!f.password) e.password = 'Enter your password.';
    setErrs(e);
    return !Object.keys(e).length;
  }

  async function submit(ev) {
    ev.preventDefault();
    setFormErr(''); setNote('');
    if (!validate()) return;
    setBusy(true);
    try {
      const b = { email: f.email.trim().toLowerCase(), password: f.password, remember: f.remember };
      const s = await (admin ? loginAdmin(b) : loginTenant(b));
      nav(loc.state?.from || homeFor(s), { replace: true });
    } catch (e) {
      setFormErr(e.message);
      setBusy(false);
    }
  }

  return (
    <AuthShell title={admin ? 'Super admin sign in' : 'Sign in'}>
      <div className="auth-tabs" role="tablist" aria-label="Account type">
        <NavLink to="/login" role="tab" className={({ isActive }) => (isActive ? 'on' : '')}><AIcon n="org" />Tenant</NavLink>
        <NavLink to="/admin/login" role="tab" className={({ isActive }) => (isActive ? 'on' : '')}><AIcon n="shield" />Super admin</NavLink>
      </div>

      <header className="auth-head">
        {admin && <span className="auth-badge"><AIcon n="shield" />Mobilise staff only</span>}
        <h1>{admin ? 'Super admin console' : 'Welcome back'}</h1>
        <p>{admin ? 'Manage every tenant, site and robot on the platform.' : 'Sign in to your organisation’s fleet dashboard.'}</p>
      </header>

      {note && <div className="auth-ok" role="status"><AIcon n="check" /><span>{note}</span></div>}
      <FormError msg={formErr} />

      <form onSubmit={submit} noValidate className="auth-form">
        <Field id="email" label={admin ? 'Staff email' : 'Email'} icon="mail" type="email" placeholder={admin ? "name@mobilise.co.in" : "you@company.com"} autoComplete="username"
          value={f.email} onChange={up('email')} error={errs.email} autoFocus={!f.email} />
        <Field id="password" label="Password" icon="lock" type="password" placeholder="••••••••" autoComplete="current-password"
          value={f.password} onChange={up('password')} error={errs.password}
          right={<button type="button" className="auth-link" onClick={() => setNote(admin ? 'Super admin passwords are reset by the platform security team.' : 'Ask your organisation admin to reset your password. Self-service reset is coming soon.')}>Forgot password?</button>} />
        <label className="auth-check"><input type="checkbox" checked={f.remember} onChange={up('remember')} /><span />Keep me signed in on this device</label>
        <Submit busy={busy}>{admin ? 'Sign in to console' : 'Sign in'}</Submit>
      </form>

      <footer className="auth-foot">
        {admin
          ? <>Not Mobilise staff? <Link to="/login">Sign in as a tenant</Link></>
          : <>New to Robot Fleet Command? <Link to="/signup">Create a tenant account</Link></>}
      </footer>
      {authMode === 'mock' && (
        <p className="auth-demo">Sample mode: any email and a password of 8 or more characters work.</p>
      )}
    </AuthShell>
  );
}
