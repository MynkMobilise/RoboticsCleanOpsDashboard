// Sign-in page for both roles. /login is tenant sign-in, /admin/login is Mobilise super admin sign-in.

import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { homeFor, useAuth } from '../../auth/AuthContext.jsx';
import { authApi, authMode, ssoStartUrl } from '../../auth/authApi.js';
import { AIcon, AuthShell, Field, FormError, Submit, isEmail } from '../../auth/AuthShell.jsx';

export function Login({ role }) {
  const admin = role === 'superadmin';
  const { loginTenant, loginAdmin } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [f, setF] = useState({ email: loc.state?.email || '', password: '', remember: true });
  const [errs, setErrs] = useState({});
  const [params, setParams] = useSearchParams();
  const [formErr, setFormErr] = useState(params.get('sso_error') || '');
  const [sso, setSso] = useState({ enabled: false });
  const [leaving, setLeaving] = useState(false);
  useEffect(() => { authApi.ssoConfig().then(setSso, () => {}); }, []);
  // Keep the SSO error on screen but out of the address bar, so a refresh does not show it again.
  useEffect(() => { if (params.has('sso_error')) setParams({}, { replace: true }); }, [params, setParams]);
  const startSso = () => { setLeaving(true); window.location.assign(ssoStartUrl({ admin, remember: f.remember, next: loc.state?.from })); };
  const showForm = !(sso.enabled && sso.only);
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

      {sso.enabled && (
        <div className="auth-form">
          <button type="button" className="auth-btn auth-sso" onClick={startSso} disabled={leaving}>
            {leaving ? <><span className="auth-spin" />Opening sign-in…</> : <><AIcon n="key" />{sso.label}</>}
          </button>
          {showForm && <div className="auth-or"><span>or use your email</span></div>}
        </div>
      )}

      {showForm && <form onSubmit={submit} noValidate className="auth-form">
        <Field id="email" label={admin ? 'Staff email' : 'Email'} icon="mail" type="email" placeholder={admin ? "name@mobilise.co.in" : "you@company.com"} autoComplete="username"
          value={f.email} onChange={up('email')} error={errs.email} autoFocus={!f.email} />
        <Field id="password" label="Password" icon="lock" type="password" placeholder="••••••••" autoComplete="current-password"
          value={f.password} onChange={up('password')} error={errs.password}
          right={<Link to="/forgot-password" state={{ email: f.email }} className="auth-link">Forgot password?</Link>} />
        <label className="auth-check"><input type="checkbox" checked={f.remember} onChange={up('remember')} /><span />Keep me signed in on this device</label>
        <Submit busy={busy}>{admin ? 'Sign in to console' : 'Sign in'}</Submit>
      </form>}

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
