// Is email sending working? A banner across the super admin console when it is not set up or failing,
// and a card on the overview with "Check again" and "Send me a test email".

import { useCallback, useEffect, useState } from 'react';
import { adminApi } from './adminApi.js';
import { useAdmin } from './AdminLayout.jsx';
import { fmtDateTime } from './ui.jsx';
import { Card, Icon } from '../components/ui.jsx';

export function useMailStatus() {
  const [s, setS] = useState(null);
  const reload = useCallback(() => adminApi.mailStatus().then(setS, () => {}), []);
  useEffect(() => { reload(); }, [reload]);
  return [s, setS, reload];
}

const SETUP = 'Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM in backend/.env, then restart the backend.';

export function MailBanner() {
  const [s] = useMailStatus();
  if (!s || s.mode === 'mock' || s.ok !== false) return null;
  return (
    <div className="mailbar" role="status">
      <Icon n="alert" />
      {s.mode === 'log'
        ? <span><b>Emails are not being sent.</b> Email sending is not set up, so invites and password links are only written to the server log. Copy the link shown after you add a user, or {SETUP.charAt(0).toLowerCase() + SETUP.slice(1)}</span>
        : <span><b>Emails are failing to send</b> through {s.host}:{s.port}. {s.error ? <code className="mono">{s.error}</code> : null} Check the SMTP settings in backend/.env. Details on the Overview page.</span>}
    </div>
  );
}

export function MailCard() {
  const { toast } = useAdmin();
  const [s, setS] = useMailStatus();
  const [busy, setBusy] = useState('');
  if (!s || s.mode === 'mock') return null;
  async function run(kind) {
    setBusy(kind);
    try {
      if (kind === 'check') setS(await adminApi.mailCheck());
      else {
        const r = await adminApi.mailTest();
        setS(r.mail);
        toast(r.status === 'SENT' ? `Test email sent to ${r.to}` : r.status === 'LOGGED' ? 'Not sent: email sending is not set up' : `Test email failed: ${r.error}`);
      }
    } catch (e) { toast(e.message); }
    setBusy('');
  }
  const state = s.mode === 'log' ? ['warn', 'Not set up'] : s.ok === true ? ['ok', 'Working'] : s.ok === false ? ['bad', 'Failing'] : ['muted', 'Not checked yet'];
  return (
    <Card title="Email sending" sub="Invites, password links and contract reminders"
      extra={<div className="aacts">
        <button className="btn sm" disabled={!!busy || s.mode === 'log'} onClick={() => run('check')}>{busy === 'check' ? 'Checking…' : 'Check again'}</button>
        <button className="btn sm" disabled={!!busy} onClick={() => run('test')}>{busy === 'test' ? 'Sending…' : 'Send me a test email'}</button>
      </div>}>
      <div className="kv">
        <div><span>Status</span><b><span className={'achip ' + state[0]}>{state[1]}</span></b></div>
        <div><span>Server</span><b>{s.mode === 'log' ? 'None (written to the server log)' : `${s.host}:${s.port}`}</b></div>
        <div><span>Sent from</span><b>{s.from || '—'}</b></div>
        <div><span>Failed in the last 24 h</span><b>{s.failedLast24h}</b></div>
      </div>
      {s.mode === 'log' && <p className="anote warn">{SETUP}</p>}
      {s.error && <p className="anote warn">Last error{s.checkedAt ? ` (${fmtDateTime(s.checkedAt)})` : ''}: <code className="mono">{s.error}</code></p>}
      {s.lastFailed && s.ok !== false && s.failedLast24h ? <p className="amuted">Last failure: {s.lastFailed.toEmail}, {fmtDateTime(s.lastFailed.createdAt)}: {s.lastFailed.error}</p> : null}
    </Card>
  );
}
