// Asks for an email and sends a reset link. The answer is the same whether or not the account exists.

import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { authApi, authMode } from '../../auth/authApi.js';
import { AIcon, AuthShell, Field, FormError, Submit, isEmail } from '../../auth/AuthShell.jsx';

export function ForgotPassword() {
  const loc = useLocation();
  const [email, setEmail] = useState(loc.state?.email || '');
  const [err, setErr] = useState('');
  const [formErr, setFormErr] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(ev) {
    ev.preventDefault();
    setFormErr('');
    if (!isEmail(email)) { setErr('Enter a valid email address.'); return; }
    setErr(''); setBusy(true);
    try {
      const r = await authApi.forgotPassword({ email: email.trim().toLowerCase() });
      setDone(r.message);
    } catch (e) { setFormErr(e.message); }
    setBusy(false);
  }

  return (
    <AuthShell title="Reset password">
      <header className="auth-head">
        <h1>Forgot password</h1>
        <p>Enter your sign-in email and we will email you a link to choose a new password.</p>
      </header>
      {done ? (
        <>
          <div className="auth-ok" role="status"><AIcon n="check" /><span>{done} Check your inbox and spam folder. The link expires in 1 hour.</span></div>
          {authMode === 'mock' && <p className="auth-demo">Sample mode sends no emails. Use “Email reset link” on the user in the super admin console to get a link.</p>}
        </>
      ) : (
        <>
          <FormError msg={formErr} />
          <form onSubmit={submit} noValidate className="auth-form">
            <Field id="email" label="Email" icon="mail" type="email" placeholder="you@company.com" autoComplete="username" autoFocus
              value={email} onChange={(e) => setEmail(e.target.value)} error={err} />
            <Submit busy={busy}>Email me a reset link</Submit>
          </form>
        </>
      )}
      <footer className="auth-foot">Remembered it? <Link to="/login">Back to sign in</Link></footer>
    </AuthShell>
  );
}
