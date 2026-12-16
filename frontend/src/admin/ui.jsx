// Small pieces shared by the super admin pages.

import { useEffect, useRef } from 'react';
import { ROLE_LABEL, TENANT_STATUS, USER_STATUS } from '../domain/tenancy.js';

export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never');
export const initials = (name) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

export const StatusBadge = ({ s }) => <span className={'abadge s-' + s.toLowerCase()}>{TENANT_STATUS[s] || USER_STATUS[s] || s}</span>;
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

/** Centered dialog. Closes on Escape or a click on the backdrop. */
export function Modal({ title, sub, onClose, children, wide }) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.querySelector('input,select,button:not(.amodal-x)')?.focus();
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="amodal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={'amodal card' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-labelledby="amodal-t" ref={ref}>
        <header>
          <div><h3 id="amodal-t">{title}</h3>{sub ? <p>{sub}</p> : null}</div>
          <button className="amodal-x" onClick={onClose} aria-label="Close">×</button>
        </header>
        {children}
      </div>
    </div>
  );
}

/** Maps server field names (e.g. "admin.email") onto the form's error keys. */
export function fieldErrors(err, map = {}) {
  const out = {};
  for (const [k, v] of Object.entries(err?.fields || {})) out[map[k] || k] = v;
  return out;
}
