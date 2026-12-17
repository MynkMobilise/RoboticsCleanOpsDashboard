// The only place the fleet dashboard gets data from.
// The tenant's real sites, robots and contracts come from GET /api/tenant/fleet (or the browser mock store
// when VITE_API_MODE=mock). Live status, positions, tasks and history are simulated per real robot on top,
// until the backend stores Keenon telemetry. VITE_FLEET_MODE=demo shows the old 4-site sample fleet instead.

import { generateFleet, planFromTenant } from '../mock/generateFleet.js';
import { simulateTick } from '../mock/simulator.js';
import { hydrate } from '../domain/hydrate.js';
import { tenantApi } from '../tenant/tenantApi.js';

const DEMO = import.meta.env.VITE_FLEET_MODE === 'demo';
export const apiMode = import.meta.env.VITE_API_MODE || 'mock';

/** Loads the tenant's fleet and returns the linked model. */
export async function loadFleet() {
  const now = new Date();
  if (DEMO) return hydrate(generateFleet(now));
  const t = await tenantApi.fleet();
  const m = hydrate(generateFleet(now, planFromTenant(t)));
  m.counts = t.counts;
  return m;
}

/** Advances live state by one step (every 2 s). Mutates the model in place. Simulated until Keenon telemetry is stored. */
export async function refreshLive(model) {
  simulateTick(model);
}
