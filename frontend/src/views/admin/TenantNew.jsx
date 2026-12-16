// Super admin: create a tenant together with its first user, who becomes the tenant admin.

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { adminApi } from '../../admin/adminApi.js';
import { useAdmin, usePage } from '../../admin/AdminLayout.jsx';
import { AccessChoice, fieldErrors, makePassword } from '../../admin/ui.jsx';
import { Field, FormError, isEmail } from '../../auth/AuthShell.jsx';
import { Icon } from '../../components/ui.jsx';
import { CODE_RE, FLEET_SIZES, PHONE_RE, slugify } from '../../domain/tenancy.js';

const EMPTY = { name: '', code: '', contactEmail: '', contactPhone: '', city: '', address: '', fleetSize: '',
  adminName: '', adminEmail: '', adminPhone: '', adminPassword: '', access: 'invite' };

const SERVER_FIELDS = { 'admin.name': 'adminName', 'admin.email': 'adminEmail', 'admin.phone': 'adminPhone', 'admin.password': 'adminPassword', email: 'adminEmail' };

export function TenantNew() {
  usePage('Add tenant', 'Create the organisation and its tenant admin in one step');
  const nav = useNavigate();
  const { toast } = useAdmin();
  const [f, setF] = useState(EMPTY);
  const [codeTouched, setCodeTouched] = useState(false);
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [existing, setExisting] = useState(null);
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));

  function validate() {
    const e = {};
    if (f.name.trim().length < 2) e.name = 'Enter the organisation’s name.';
    if (!CODE_RE.test(f.code)) e.code = 'Use 3–32 lowercase letters, numbers or dashes.';
    if (f.contactEmail && !isEmail(f.contactEmail)) e.contactEmail = 'Enter a valid email, or leave it blank.';
    if (f.contactPhone && !PHONE_RE.test(f.contactPhone.trim())) e.contactPhone = 'Enter a valid phone number, or leave it blank.';
    if (f.adminName.trim().length < 2) e.adminName = 'Enter the admin’s full name.';
    if (!isEmail(f.adminEmail)) e.adminEmail = 'Enter a valid email. The admin signs in with it.';
    if (f.adminPhone && !PHONE_RE.test(f.adminPhone.trim())) e.adminPhone = 'Enter a valid phone number, or leave it blank.';
    if (f.access === 'password' && f.adminPassword.length < 8) e.adminPassword = 'Use at least 8 characters.';
    setErrs(e);
    return !Object.keys(e).length;
  }

  async function submit(ev) {
    ev.preventDefault();
    setFormErr('');
    if (!validate()) return;
    setBusy(true);
    try {
      const invite = f.access === 'invite';
      const r = await adminApi.createTenant({
        name: f.name.trim(), code: f.code, contactEmail: f.contactEmail.trim().toLowerCase(), contactPhone: f.contactPhone.trim(),
        city: f.city.trim(), address: f.address.trim(), fleetSize: f.fleetSize,
        admin: { name: f.adminName.trim(), email: f.adminEmail.trim().toLowerCase(), phone: f.adminPhone.trim(),
          sendInvite: invite, password: invite ? '' : f.adminPassword },
      });
      toast(`${r.tenant.name} created`);
      const email = f.adminEmail.trim().toLowerCase();
      nav(`/admin/tenants/${r.tenant.id}`, { state: { created: invite ? { invite: r.invite, email, name: f.adminName.trim() } : { email, password: f.adminPassword } } });
    } catch (e) {
      setErrs(fieldErrors(e, SERVER_FIELDS));
      setFormErr(e.message);
      setExisting(e.existing || null);
      setBusy(false);
    }
  }

  return (
    <section className="card aform-card">
      <header className="ahead">
        <Link to="/admin/tenants" className="aback"><Icon n="back" />All tenants</Link>
      </header>
      <FormError msg={formErr} />
      {existing && (
        <p className="anote">
          If you clicked Create twice, the first click already created it. <Link to={`/admin/tenants/${existing.id}`}>Open {existing.name}</Link> to
          see its tenant admin, and use <b>Resend invite</b> there if the email did not arrive.
        </p>
      )}
      <form onSubmit={submit} noValidate className="auth-form">
        <fieldset>
          <legend><b>1</b>Organisation</legend>
          <div className="auth-row">
            <Field id="name" label="Organisation name" icon="org" placeholder="Acme Facilities Pvt Ltd" value={f.name} error={errs.name} autoFocus
              onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, name: v, ...(codeTouched ? {} : { code: slugify(v) }) })); }} />
            <Field id="code" label="Workspace ID" icon="key" placeholder="acme-facilities" value={f.code} error={errs.code} hint="Unique, used in links and reports."
              onChange={(e) => { setCodeTouched(true); setF((p) => ({ ...p, code: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32) })); }} />
          </div>
          <div className="auth-row">
            <Field id="contactEmail" label={<>Contact email <em>optional</em></>} icon="mail" type="email" placeholder="Defaults to the admin’s email"
              value={f.contactEmail} onChange={up('contactEmail')} error={errs.contactEmail} />
            <Field id="contactPhone" label={<>Contact phone <em>optional</em></>} icon="phone" type="tel" placeholder="+91 98765 43210"
              value={f.contactPhone} onChange={up('contactPhone')} error={errs.contactPhone} />
          </div>
          <div className="auth-row">
            <Field id="city" label={<>City <em>optional</em></>} icon="org" placeholder="Gurugram" value={f.city} onChange={up('city')} />
            <Field id="address" label={<>Address <em>optional</em></>} icon="org" placeholder="Building, street, area" value={f.address} onChange={up('address')} />
          </div>
          <div className="af">
            <div className="af-top"><span className="af-lbl">Fleet size <em>optional</em></span></div>
            <div className="auth-chips" role="radiogroup" aria-label="Fleet size">
              {FLEET_SIZES.map(([v, l]) => (
                <button type="button" key={v} role="radio" aria-checked={f.fleetSize === v} className={f.fleetSize === v ? 'on' : ''}
                  onClick={() => setF((p) => ({ ...p, fleetSize: p.fleetSize === v ? '' : v }))}>{l}</button>
              ))}
            </div>
          </div>
        </fieldset>

        <fieldset>
          <legend><b>2</b>Tenant admin</legend>
          <p className="anote">This person manages the tenant’s users and sites. You can add more users and admins after the tenant is created.</p>
          <div className="auth-row">
            <Field id="adminName" label="Full name" icon="user" placeholder="Priya Sharma" value={f.adminName} onChange={up('adminName')} error={errs.adminName} autoComplete="off" />
            <Field id="adminEmail" label="Email (sign-in)" icon="mail" type="email" placeholder="priya@acme.com" value={f.adminEmail} onChange={up('adminEmail')} error={errs.adminEmail} autoComplete="off" />
          </div>
          <div className="auth-row">
            <Field id="adminPhone" label={<>Phone <em>optional</em></>} icon="phone" type="tel" placeholder="+91 98765 43210" value={f.adminPhone} onChange={up('adminPhone')} error={errs.adminPhone} />
            {f.access === 'password'
              ? <Field id="adminPassword" label="Temporary password" icon="lock" type="text" placeholder="At least 8 characters" value={f.adminPassword}
                  onChange={up('adminPassword')} error={errs.adminPassword} autoComplete="new-password"
                  right={<button type="button" className="auth-link" onClick={() => setF((p) => ({ ...p, adminPassword: makePassword() }))}>Generate</button>} />
              : <div />}
          </div>
          <AccessChoice value={f.access} onChange={(access) => setF((p) => ({ ...p, access, adminPassword: access === 'password' && !p.adminPassword ? makePassword() : p.adminPassword }))} />
        </fieldset>

        <div className="aform-acts">
          <Link to="/admin/tenants" className="btn">Cancel</Link>
          <button type="submit" className="btn pri" disabled={busy}>{busy ? 'Creating…' : 'Create tenant'}</button>
        </div>
      </form>
    </section>
  );
}
