// The only place the fleet dashboard gets data from.
//   http: GET /api/tenant/fleet (stored telemetry for the tenant's robots), then GET /api/tenant/fleet/live every 2 s.
//   mock: the tenant's sites, robots and contracts from the browser store, with telemetry simulated in the browser.
// VITE_FLEET_MODE=demo shows the old 4-site sample fleet instead.

import { generateFleet, planFromTenant } from '../mock/generateFleet.js';
import { simulateTick } from '../mock/simulator.js';
import { applyLive, hydrate } from '../domain/hydrate.js';
import { tenantApi } from '../tenant/tenantApi.js';

const DEMO = import.meta.env.VITE_FLEET_MODE === 'demo';
export const apiMode = import.meta.env.VITE_API_MODE || 'mock';
const HTTP = apiMode === 'http' && !DEMO;

/** Loads the tenant's fleet and returns the linked model. */
export async function loadFleet() {
  const now = new Date();
  if (DEMO) return hydrate(generateFleet(now));
  if (HTTP) {
    const dto = await tenantApi.fleet();
    const m = hydrate(dto);
    m.liveSince = dto.generatedAt;
    return m;
  }
  const t = await tenantApi.fleet();
  const m = hydrate(generateFleet(now, planFromTenant(t)));
  m.counts = t.counts;
  m.telemetry = 'browser';
  return m;
}

/**
 * Advances live state by one step (every 2 s). Mutates the model in place.
 * Returns 'reload' when robots, sites or maps changed and the whole snapshot should be loaded again.
 */
export async function refreshLive(model) {
  if (!HTTP) { simulateTick(model); return null; }
  const patch = await tenantApi.fleetLive(model.liveSince);
  if (patch.fleetKey !== model.fleetKey) return 'reload';
  applyLive(model, patch);
  model.liveSince = patch.at;
  return null;
}
