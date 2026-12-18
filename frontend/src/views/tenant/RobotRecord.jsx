// The robot's record from the robot master (GET /api/tenant/robots/:id), shown in the robot panel:
// serial, model, Keenon device ID, warranty, contracts and its history with this organisation.
// Tenant admins can give the robot a friendly name.

import { useEffect, useState } from 'react';
import { tenantApi } from '../../tenant/tenantApi.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useDash } from '../../state/DashboardContext.jsx';
import { RobotStatusBadge, fmtDate, fmtDateTime } from '../../admin/ui.jsx';
import { CONTRACT_STATE, ROBOT_ACTION } from '../../domain/tenancy.js';
import { KV, Note, Section } from '../../components/ui.jsx';

const code = (v) => (v ? <code>{v}</code> : '—');
const warranty = (until, days) => (!until ? 'Not recorded' : days < 0 ? `Ended ${fmtDate(until)}` : `${fmtDate(until)} · ${days} day${days === 1 ? '' : 's'} left`);

export function RobotRecord({ dbId }) {
  const { session } = useAuth();
  const { reload, toast } = useDash();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setD(null); tenantApi.getRobot(dbId).then(setD, (e) => setErr(e.message)); }, [dbId]);
  const isAdmin = session.user.role === 'TENANT_ADMIN';

  if (err) return <Section h="Robot record"><Note>{err}</Note></Section>;
  if (!d) return <Section h="Robot record"><Note>Loading…</Note></Section>;
  const r = d.robot;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try { await tenantApi.renameRobot(r.id, edit); toast('Robot name saved'); setEdit(null); await reload(); }
    catch (er) { toast(er.message); setBusy(false); }
  }

  return (
    <>
      <Section h="Robot record">
        {edit !== null ? (
          <form className="rname" onSubmit={save}>
            <input aria-label="Robot name" value={edit} maxLength={120} placeholder={r.serialNo} onChange={(e) => setEdit(e.target.value)} autoFocus />
            <button className="btn pri sm" disabled={busy}>Save</button>
            <button type="button" className="btn sm" onClick={() => setEdit(null)}>Cancel</button>
          </form>
        ) : null}
        <KV items={[
          ['Name', <span key="n">{r.name || <em className="amuted">Not named</em>}{isAdmin && edit === null ? <button className="auth-link" style={{ marginLeft: 8 }} onClick={() => setEdit(r.name || '')}>Rename</button> : null}</span>],
          ['Serial no.', code(r.serialNo)], ['Model', `${r.manufacturer} ${r.model}`], ['Keenon device ID', code(r.keenonDeviceId)],
          ['Record status', <RobotStatusBadge key="s" s={r.status} />], ['Site', r.site?.name || 'Not mapped'],
          ['Purchased', fmtDate(r.purchaseDate)], ['Warranty', warranty(r.warrantyUntil, d.warrantyDays)], ['With you since', fmtDate(r.assignedAt)],
        ]} />
        {r.notes ? <Note>{r.notes}</Note> : null}
      </Section>
      <Section h="Contracts for this robot">
        {d.contracts.length ? (
          <div className="kvlist">
            {d.contracts.map((c) => (
              <div key={c.id}><b>{c.type} <code>{c.contractNo}</code></b><span>{fmtDate(c.startDate)} – {fmtDate(c.endDate)} · {CONTRACT_STATE[c.state]} · PM {c.pmVisitsDone}/{c.pmVisits}</span></div>
            ))}
          </div>
        ) : <Note>No AMC or CMC contract covers this robot.</Note>}
      </Section>
      <Section h="History with your organisation">
        {d.history.length ? (
          <div className="kvlist">
            {d.history.map((h) => (
              <div key={h.id}><b>{ROBOT_ACTION[h.action]}{h.site ? ` ${h.site.name}` : h.action.endsWith('TENANT') ? ' your organisation' : ''}</b>
                <span>{fmtDateTime(h.at)}{h.by ? ` · by ${h.by.mobilise ? 'Mobilise' : h.by.name}` : ''}</span></div>
            ))}
          </div>
        ) : <Note>No changes recorded yet.</Note>}
      </Section>
    </>
  );
}
