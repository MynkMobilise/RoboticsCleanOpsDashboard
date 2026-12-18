// The tenant's own AMC/CMC contracts as Mobilise records them (GET /api/tenant/contracts), read-only.
// Shown on top of the per-robot contract views, and on its own when no robot is mapped to a site yet.

import { useEffect, useState } from 'react';
import { tenantApi } from '../../tenant/tenantApi.js';
import { CONTRACT_STATE, CONTRACT_TYPE } from '../../domain/tenancy.js';
import { fmtDate } from '../../admin/ui.jsx';
import { Card, Mono, Prog } from '../../components/ui.jsx';

const ORDER = { EXPIRING: 0, ACTIVE: 1, UPCOMING: 2, EXPIRED: 3 };
const left = (c) => (c.state === 'UPCOMING' ? `starts ${fmtDate(c.startDate)}` : c.daysLeft < 0 ? `ended ${fmtDate(c.endDate)}` : c.daysLeft === 0 ? 'ends today' : `${c.daysLeft} day${c.daysLeft === 1 ? '' : 's'} left`);

export function ContractList() {
  const [list, setList] = useState(null);
  const [err, setErr] = useState('');
  const [showOld, setShowOld] = useState(false);
  useEffect(() => { tenantApi.listContracts().then((r) => setList(r.contracts), (e) => setErr(e.message)); }, []);

  const sorted = (list || []).slice().sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.endDate.localeCompare(b.endDate));
  const shown = showOld ? sorted : sorted.filter((c) => c.state !== 'EXPIRED');
  const expired = sorted.length - sorted.filter((c) => c.state !== 'EXPIRED').length;

  return (
    <Card title="Your contracts" sub="Maintenance contracts Mobilise has on record for your organisation"
      extra={expired ? <button className="btn sm" onClick={() => setShowOld((v) => !v)}>{showOld ? 'Hide expired' : `Show ${expired} expired`}</button> : null}>
      {err && <p className="auth-err" role="alert">{err}</p>}
      {!list && !err && <p className="amuted">Loading…</p>}
      {list && !list.length && <p className="amuted">No AMC or CMC contract on record yet. Contact Mobilise to cover your robots.</p>}
      {list && list.length > 0 && !shown.length && <p className="amuted">All your contracts have expired. Contact Mobilise to renew.</p>}
      <div className="clist">
        {shown.map((c) => (
          <article key={c.id} className={'ccard ' + c.state.toLowerCase()}>
            <header>
              <span className={'abadge ct-' + c.state.toLowerCase()}>{CONTRACT_STATE[c.state]}</span>
              <b>{CONTRACT_TYPE[c.type]}</b>
              <Mono>{c.contractNo}</Mono>
            </header>
            <div className="ccard-dates">
              <span>{fmtDate(c.startDate)} – {fmtDate(c.endDate)}</span><em>{left(c)}</em>
            </div>
            <div className="ccard-pm">
              <span>Preventive maintenance visits</span><b>{c.pmVisitsDone} of {c.pmVisits}</b>
              <Prog pct={c.pmVisits ? Math.round((100 * c.pmVisitsDone) / c.pmVisits) : 0}>{''}</Prog>
            </div>
            {c.provider && <p><small>Service by</small> {c.provider}</p>}
            {c.scope && <p className="amuted">{c.scope}</p>}
            <div className="ccard-robots">
              <small>{c.robotCount} robot{c.robotCount === 1 ? '' : 's'} covered</small>
              <div>{c.robots.map((r) => (
                <span key={r.id} className="chip" title={r.withTenant ? r.site?.name || 'Not mapped to a site' : 'No longer with your organisation'}>
                  {r.name || r.serialNo}{r.site ? ` · ${r.site.name}` : ''}{r.withTenant ? '' : ' (returned)'}
                </span>
              ))}</div>
            </div>
          </article>
        ))}
      </div>
    </Card>
  );
}
