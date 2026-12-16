// Small pieces shared by the super admin pages.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ROBOT_STATUS, ROLE_LABEL, TENANT_STATUS, USER_STATUS } from '../domain/tenancy.js';

export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never');
export const initials = (name) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

export const StatusBadge = ({ s }) => <span className={'abadge s-' + s.toLowerCase()}>{TENANT_STATUS[s] || USER_STATUS[s] || s}</span>;
export const RobotStatusBadge = ({ s }) => <span className={'abadge rb-' + s.toLowerCase()}>{ROBOT_STATUS[s] || s}</span>;
export const RoleBadge = ({ r }) => <span className={'abadge r-' + r.toLowerCase()}>{ROLE_LABEL[r] || r}</span>;

/** A readable random password: 3 letter groups + digits, e.g. "Kopa-Rite-Muvo-42". */
export function makePassword() {
  const c = 'bcdfghjkmnprstvz', v = 'aeiou';
  const pick = (s) => s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length];
  const word = () => pick(c).toUpperCase() + pick(v) + pick(c) + pick(v);
  return `${word()}-${word()}-${word()}-${10 + (crypto.getRandomValues(new Uint32Array(1))[0] % 90)}`;
}

/** Labelled <select> styled like the auth inputs. */
export function SelectField({ id, label, value, onChange, options, error }) {
  return (
    <div className={'af' + (error ? ' bad' : '')}>
      <div className="af-top"><label htmlFor={id}>{label}</label></div>
      <div className="af-box"><select id={id} value={value} onChange={onChange}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      {error && <p className="af-msg">{error}</p>}
    </div>
  );
}

/**
 * Centered dialog. Closes on Escape or a click on the backdrop.
 * Rendered into <body> through a portal: inside a card (which may carry a transform from its entry animation)
 * a position:fixed dialog would be placed and clipped relative to that card instead of the window.
 */
export function Modal({ title, sub, onClose, children, wide }) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.querySelector('input,select,button:not(.amodal-x)')?.focus();
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); prev?.focus?.(); };
  }, [onClose]);
  return createPortal(
    <div className="amodal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={'amodal card' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-labelledby="amodal-t" ref={ref}>
        <header>
          <div><h3 id="amodal-t">{title}</h3>{sub ? <p>{sub}</p> : null}</div>
          <button className="amodal-x" onClick={onClose} aria-label="Close">×</button>
        </header>
        {/* Only the body scrolls, so the card's corner marks stay on the frame and no scrollbar shows. */}
        <div className="amodal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Maps server field names (e.g. "admin.email") onto the form's error keys. */
export function fieldErrors(err, map = {}) {
  const out = {};
  for (const [k, v] of Object.entries(err?.fields || {})) out[map[k] || k] = v;
  return out;
}

/** How a new user gets in: an emailed invite link (recommended) or a temporary password the admin shares. */
export function AccessChoice({ value, onChange }) {
  const OPTS = [
    ['invite', 'Email an invite link', 'They choose their own password from the link. Expires in 3 days.'],
    ['password', 'Set a temporary password', 'You share it with them yourself. No email is sent.'],
  ];
  return (
    <div className="aaccess" role="radiogroup" aria-label="How they sign in the first time">
      {OPTS.map(([v, title, sub]) => (
        <label key={v} className={value === v ? 'on' : ''}>
          <input type="radio" name="access" value={v} checked={value === v} onChange={() => onChange(v)} />
          <span><b>{title}</b><small>{sub}</small></span>
        </label>
      ))}
    </div>
  );
}

/** Result of creating a user, sending an invite or resetting a password, shown above the tenant page. */
export function AccessNotice({ n, onClose, toast }) {
  const copy = (txt, msg) => navigator.clipboard?.writeText(txt).then(() => toast(msg), () => toast('Copy was blocked by the browser'));
  if (n.invite) {
    const { invite: iv } = n;
    const what = iv.kind === 'INVITE' ? 'Invite' : 'Password reset link';
    const ok = iv.status === 'SENT';
    return (
      <div className={'acreds' + (ok ? '' : ' warn')} role="status">
        <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v12H3zM3 7l9 6 9-6" /></svg>
        <div>
          <b>{n.title ? n.title + ' ' : ''}{ok ? `${what} emailed to ${n.email}.` : iv.status === 'LOGGED' ? `${what} for ${n.email} was not emailed: email sending is not set up yet.` : `${what} email to ${n.email} failed.`}</b>
          {iv.error && <p>{iv.error}</p>}
          <p>{ok ? 'You can also share the link yourself:' : 'Share this one-time link with them instead:'} <code className="mono alink">{iv.url}</code></p>
          <small>The link works once and expires in 3 days.</small>
        </div>
        <div className="acreds-acts">
          <button className="btn sm" onClick={() => copy(iv.url, 'Link copied')}>Copy link</button>
          <button className="btn sm" onClick={onClose}>Done</button>
        </div>
      </div>
    );
  }
  return (
    <div className="acreds" role="status">
      <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
      <div>
        <b>{n.title || 'Tenant created. Share these sign-in details with the tenant admin.'}</b>
        <p>Email <code className="mono">{n.email}</code> · Temporary password <code className="mono">{n.password}</code> · Sign in at <code className="mono">{location.origin}/login</code></p>
        <small>The password is shown only now.</small>
      </div>
      <div className="acreds-acts">
        <button className="btn sm" onClick={() => copy(`Robot Fleet Command sign-in\n${location.origin}/login\nEmail: ${n.email}\nTemporary password: ${n.password}`, 'Sign-in details copied')}>Copy</button>
        <button className="btn sm" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

/** "Showing 26–50 of 112" with previous/next. Hidden when everything fits on one page. */
export function Pager({ page, pageSize, total, onPage }) {
  if (!total || total <= pageSize) return null;
  const last = Math.ceil(total / pageSize);
  return (
    <div className="apager">
      <span>Showing {(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} of {total}</span>
      <button className="btn sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>‹ Previous</button>
      <span className="amuted">Page {page} of {last}</span>
      <button className="btn sm" disabled={page >= last} onClick={() => onPage(page + 1)}>Next ›</button>
    </div>
  );
}

/** Small "More" menu for row actions. items: [[label, onClick, { danger, disabled, title }]] */
export function MoreMenu({ items, label = 'More actions' }) {
  const [pos, setPos] = useState(null); // fixed position of the open menu, or null when closed
  const btn = useRef(null);
  const list = useRef(null);
  const open = !!pos;
  function toggle() {
    if (open) { setPos(null); return; }
    const r = btn.current.getBoundingClientRect();
    const h = 44 * items.filter(Boolean).length + 12;
    const up = r.bottom + h > innerHeight - 8;
    setPos({ right: Math.max(8, innerWidth - r.right), ...(up ? { bottom: innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
  }
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!list.current?.contains(e.target) && !btn.current?.contains(e.target)) setPos(null); };
    const key = (e) => { if (e.key === 'Escape') setPos(null); };
    const away = () => setPos(null);
    addEventListener('mousedown', close); addEventListener('keydown', key); addEventListener('resize', away); addEventListener('scroll', away, true);
    list.current?.querySelector('button:not(:disabled)')?.focus();
    return () => { removeEventListener('mousedown', close); removeEventListener('keydown', key); removeEventListener('resize', away); removeEventListener('scroll', away, true); };
  }, [open]);
  return (
    <>
      <button ref={btn} className="btn sm" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={toggle}>More ▾</button>
      {open && createPortal(
        <div ref={list} className="amenu-list" role="menu" style={pos}>
          {items.filter(Boolean).map(([text, fn, o = {}]) => (
            <button key={text} role="menuitem" className={o.danger ? 'danger' : ''} disabled={o.disabled} title={o.title}
              onClick={() => { setPos(null); fn(); }}>{text}</button>
          ))}
        </div>, document.body)}
    </>
  );
}

/** Confirmation dialog for deletes. If `typeToConfirm` is set, the user must type it first. */
export function ConfirmDelete({ title, sub, children, typeToConfirm, action = 'Delete', onClose, onConfirm }) {
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = !typeToConfirm || typed.trim().toLowerCase() === typeToConfirm.toLowerCase();
  async function go() {
    setBusy(true); setErr('');
    try { await onConfirm(typed.trim()); } catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal title={title} sub={sub} onClose={onClose}>
      {err && <div className="auth-err" role="alert"><span>{err}</span></div>}
      <div className="anote">{children}</div>
      {typeToConfirm && (
        <div className="af">
          <div className="af-top"><label htmlFor="c-type">Type <b className="mono">{typeToConfirm}</b> to confirm</label></div>
          <div className="af-box"><input id="c-type" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></div>
        </div>
      )}
      <div className="aform-acts">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn danger solid" disabled={!ok || busy} onClick={go}>{busy ? 'Deleting…' : action}</button>
      </div>
    </Modal>
  );
}
