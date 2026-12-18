// Recording upkeep (part cleaned or replaced, tank emptied or refilled) and showing who did what.
// Only for robots from the robot master (r.dbId); the demo fleet has nothing to record against.

import { useEffect, useState } from 'react';
import { tenantApi } from '../tenant/tenantApi.js';
import { useDash } from '../state/DashboardContext.jsx';
import { fmtDateTime } from '../admin/ui.jsx';
import { UPKEEP_ACTIONS, UPKEEP_LABEL, UPKEEP_PAST, applyUpkeep } from '../domain/upkeep.js';
import { Card, Note, Rows, Section } from './ui.jsx';

const EVT = 'cleanops:upkeep';

function useUpkeep(filter, keep = () => true) {
  const [entries, setEntries] = useState(null);
  const [err, setErr] = useState('');
  const key = JSON.stringify(filter);
  useEffect(() => {
    let live = true;
    const load = () => tenantApi.listUpkeep(filter).then((d) => live && setEntries(d.entries), (e) => live && setErr(e.message));
    load();
    window.addEventListener(EVT, load);
    return () => { live = false; window.removeEventListener(EVT, load); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { entries: entries && entries.filter(keep), err };
}

const Entry = ({ l, robot = true }) => (
  <div className="row ulog">
    <span className="rn">
      <b>{l.componentName} {UPKEEP_PAST[l.action].toLowerCase()}{robot ? <> · {l.robotName || l.serialNo}</> : null}</b>
      <small>{fmtDateTime(l.at)}{l.by ? ` · ${l.by}` : ''}{l.note ? ` · ${l.note}` : ''}</small>
    </span>
  </div>
);

/** Drawer section for one robot's component: action buttons plus its recent upkeep. */
export function UpkeepPanel({ r, k }) {
  const { toast } = useDash();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const { entries, err } = useUpkeep({ robotId: r.dbId, limit: 50 }, (l) => l.component === k);
  if (!r.dbId) return null;

  async function act(action) {
    setBusy(true);
    try {
      await tenantApi.recordUpkeep(r.dbId, { component: k, action, note });
      applyUpkeep(r, k, action);
      setNote('');
      toast(`${UPKEEP_PAST[action]} · saved`);
      window.dispatchEvent(new Event(EVT));
    } catch (e) { toast(e.message); }
    setBusy(false);
  }

  return (
    <Section h="Record upkeep">
      <div className="upk">
        <input aria-label="Note" value={note} maxLength={255} placeholder="Note (optional), e.g. part no. or who fitted it" onChange={(e) => setNote(e.target.value)} />
        <div className="acts">
          {UPKEEP_ACTIONS[k].map((a) => <button key={a} className={'btn sm' + (a === UPKEEP_ACTIONS[k][0] ? ' pri' : '')} disabled={busy} onClick={() => act(a)}>{UPKEEP_LABEL[a]}</button>)}
        </div>
      </div>
      {err ? <Note>{err}</Note> : !entries ? <Note>Loading…</Note> : entries.length
        ? <Rows>{entries.slice(0, 6).map((l) => <Entry key={l.id} l={l} robot={false} />)}</Rows>
        : <Note>Nothing recorded for this part yet.</Note>}
    </Section>
  );
}

/** Card with the latest upkeep across the robots in view, for the given components. */
export function UpkeepLog({ rs, comps, title = 'Recent upkeep' }) {
  const ids = new Set(rs.map((r) => r.dbId).filter(Boolean));
  const ks = new Set(comps);
  const { entries, err } = useUpkeep({ limit: 200 }, (l) => ids.has(l.robotId) && ks.has(l.component));
  if (!ids.size) return null;
  return (
    <Card title={title} sub="Recorded by your team from any part or tank · newest first">
      {err ? <Note>{err}</Note> : !entries ? <Note>Loading…</Note> : (
        <Rows scroll style={{ maxHeight: 260 }} empty="Nothing recorded yet. Open a part or tank and use Record upkeep.">
          {entries.slice(0, 30).map((l) => <Entry key={l.id} l={l} />)}
        </Rows>
      )}
    </Card>
  );
}
