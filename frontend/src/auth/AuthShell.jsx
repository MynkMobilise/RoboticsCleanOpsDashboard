// Shared frame for the login and signup pages: brand panel on the left, form card on the right.

import { useEffect, useState } from 'react';
import { Fx } from '../components/Fx.jsx';

const I = {
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  org: 'M4 20V6l8-3 8 3v14M9 20v-5h6v5M8 9h.01M12 9h.01M16 9h.01M8 12h.01M12 12h.01M16 12h.01',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  phone: 'M7 3h10v18H7zM11 18h2',
  key: 'M14 7a4 4 0 1 1-3.4 6.1L4 19.7V22h3v-2h2v-2h2l1.4-1.4A4 4 0 0 1 14 7zM15.5 8.5h.01',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z M9 12l2 2 4-4',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  alert: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  check: 'M5 12l5 5 9-10',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  robot: 'M9 3h6M12 3v3M6 6h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM9 11v2M15 11v2',
  plug: 'M8 3v5M16 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  note: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5',
  pin: 'M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  building: 'M4 21V5l8-2v18M12 9l8 2v10M3 21h18M7 8h2M7 12h2M7 16h2M15 14h2M15 17h2',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
};
export const AIcon = ({ n }) => <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d={I[n]} /></svg>;

const STATS = [['24/7', 'Live telemetry'], ['17', 'Fleet reports'], ['1', 'Console for every site']];

export function AuthShell({ title, children, wide }) {
  useEffect(() => { document.title = `${title} · Robot Fleet Command`; }, [title]);
  return (
    <>
      <Fx />
      <div className="auth">
        <section className="auth-brand" aria-hidden="true">
          <div className="logo"><img src="/img/mobilise-logo.png" alt="" /></div>
          <div className="auth-hud">
            <span className="auth-ring" /><span className="auth-ring r2" />
            <img className="auth-bot" src="/img/c40-angle.jpg" alt="" />
          </div>
          <div className="auth-copy">
            <small>Keenon KLEENBOT C40 · CleanOps</small>
            <h2>Robot Fleet Command</h2>
            <p>Track every cleaning robot, task and fault across your sites, live from one console.</p>
          </div>
          <ul className="auth-stats">{STATS.map(([v, l]) => <li key={l}><b>{v}</b><span>{l}</span></li>)}</ul>
        </section>
        <main className="auth-main">
          <div className={'auth-card card' + (wide ? ' wide' : '')}>{children}</div>
          <p className="auth-legal">© {new Date().getFullYear()} Mobilise · Robotics CleanOps</p>
        </main>
      </div>
    </>
  );
}

/** Labelled input with an icon, an optional show/hide toggle for passwords and an inline error. */
export function Field({ id, label, icon, type = 'text', error, hint, right, ...rest }) {
  const [show, setShow] = useState(false);
  const isPw = type === 'password';
  return (
    <div className={'af' + (error ? ' bad' : '')}>
      <div className="af-top"><label htmlFor={id}>{label}</label>{right}</div>
      <div className="af-box">
        <AIcon n={icon} />
        <input id={id} name={id} type={isPw && show ? 'text' : type} aria-invalid={!!error} aria-describedby={error || hint ? id + '-msg' : undefined} {...rest} />
        {isPw && (
          <button type="button" className="af-eye" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
            <AIcon n={show ? 'eyeOff' : 'eye'} />
          </button>
        )}
      </div>
      {(error || hint) && <p id={id + '-msg'} className="af-msg">{error || hint}</p>}
    </div>
  );
}

export const FormError = ({ msg }) => msg ? <div className="auth-err" role="alert"><AIcon n="alert" /><span>{msg}</span></div> : null;

export function Submit({ busy, children }) {
  return (
    <button type="submit" className="auth-btn" disabled={busy}>
      {busy ? <><span className="auth-spin" />Please wait…</> : <>{children}<AIcon n="arrow" /></>}
    </button>
  );
}

export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
