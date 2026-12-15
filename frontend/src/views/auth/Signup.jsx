// Tenant self-signup: creates the organisation's workspace and its first admin user.
// Super admins are not created here; Mobilise provisions them.

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext.jsx';
import { AIcon, AuthShell, Field, FormError, Submit, isEmail } from '../../auth/AuthShell.jsx';

const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
const FLEET = ['1–5 robots', '6–20 robots', '21–50 robots', '50+ robots'];

function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(4, s);
}
const STRENGTH = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];

export function Signup() {
  const { signupTenant } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ orgName: '', workspace: '', fleet: '', name: '', email: '', phone: '', password: '', confirm: '', terms: false });
  const [wsTouched, setWsTouched] = useState(false);
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const pw = strength(f.password);

  function validate() {
    const e = {};
    if (f.orgName.trim().length < 2) e.orgName = 'Enter your organisation’s name.';
    if (!/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/.test(f.workspace)) e.workspace = 'Use 3–32 lowercase letters, numbers or dashes.';
    if (f.name.trim().length < 2) e.name = 'Enter your full name.';
    if (!isEmail(f.email)) e.email = 'Enter a valid work email.';
    if (f.phone && !/^\+?[\d\s-]{8,16}$/.test(f.phone)) e.phone = 'Enter a valid phone number, or leave it blank.';
    if (f.password.length < 8) e.password = 'Use at least 8 characters.';
    else if (pw < 2) e.password = 'Add upper and lower case letters, a number or a symbol.';
    if (f.confirm !== f.password) e.confirm = 'Passwords do not match.';
    if (!f.terms) e.terms = 'Accept the terms to continue.';
    setErrs(e);
    return !Object.keys(e).length;
  }

  async function submit(ev) {
    ev.preventDefault();
    setFormErr('');
    if (!validate()) return;
    setBusy(true);
    try {
      const { tenant } = await signupTenant({
        orgName: f.orgName.trim(), workspace: f.workspace, fleetSize: f.fleet || null,
        name: f.name.trim(), email: f.email.trim().toLowerCase(), phone: f.phone.trim() || null, password: f.password,
      });
      nav('/login', { state: { email: f.email.trim().toLowerCase(), notice: `Workspace “${tenant.name}” is ready. Sign in with the email and password you just set.` } });
    } catch (e) {
      setFormErr(e.message);
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Create tenant account" wide>
      <header className="auth-head">
        <span className="auth-badge"><AIcon n="org" />New tenant</span>
        <h1>Create your workspace</h1>
        <p>Set up your organisation and its first admin. You can invite your team and add sites after you sign in.</p>
      </header>
      <FormError msg={formErr} />

      <form onSubmit={submit} noValidate className="auth-form">
        <fieldset>
          <legend><b>1</b>Organisation</legend>
          <div className="auth-row">
            <Field id="orgName" label="Organisation name" icon="org" placeholder="Acme Facilities Pvt Ltd" autoComplete="organization" autoFocus
              value={f.orgName} error={errs.orgName}
              onChange={(e) => setF({ ...f, orgName: e.target.value, ...(wsTouched ? {} : { workspace: slug(e.target.value) }) })} />
            <Field id="workspace" label="Workspace ID" icon="key" placeholder="acme-facilities"
              value={f.workspace} error={errs.workspace} hint="A unique ID for your organisation."
              onChange={(e) => { setWsTouched(true); setF({ ...f, workspace: slug(e.target.value) }); }} />
          </div>
          <div className="af">
            <div className="af-top"><span className="af-lbl">Fleet size <em>optional</em></span></div>
            <div className="auth-chips" role="radiogroup" aria-label="Fleet size">
              {FLEET.map((x) => (
                <button type="button" key={x} role="radio" aria-checked={f.fleet === x} className={f.fleet === x ? 'on' : ''} onClick={() => setF({ ...f, fleet: f.fleet === x ? '' : x })}>{x}</button>
              ))}
            </div>
          </div>
        </fieldset>

        <fieldset>
          <legend><b>2</b>Your admin account</legend>
          <div className="auth-row">
            <Field id="name" label="Full name" icon="user" placeholder="Priya Sharma" autoComplete="name" value={f.name} onChange={up('name')} error={errs.name} />
            <Field id="phone" label={<>Phone <em>optional</em></>} icon="phone" type="tel" placeholder="+91 98765 43210" autoComplete="tel" value={f.phone} onChange={up('phone')} error={errs.phone} />
          </div>
          <Field id="email" label="Work email" icon="mail" type="email" placeholder="you@company.com" autoComplete="email" value={f.email} onChange={up('email')} error={errs.email} />
          <div className="auth-row">
            <div>
              <Field id="password" label="Password" icon="lock" type="password" placeholder="At least 8 characters" autoComplete="new-password" value={f.password} onChange={up('password')} error={errs.password} />
              {f.password && (
                <div className={'auth-meter s' + pw} aria-live="polite"><i /><i /><i /><i /><span>{STRENGTH[pw]}</span></div>
              )}
            </div>
            <Field id="confirm" label="Confirm password" icon="lock" type="password" placeholder="Repeat password" autoComplete="new-password" value={f.confirm} onChange={up('confirm')} error={errs.confirm} />
          </div>
        </fieldset>

        <label className={'auth-check' + (errs.terms ? ' bad' : '')}>
          <input type="checkbox" checked={f.terms} onChange={up('terms')} /><span />
          I agree to the Terms of Service and Privacy Policy
        </label>
        {errs.terms && <p className="af-msg terms">{errs.terms}</p>}
        <Submit busy={busy}>Create workspace</Submit>
      </form>

      <footer className="auth-foot">Already have a workspace? <Link to="/login">Sign in</Link></footer>
    </AuthShell>
  );
}
