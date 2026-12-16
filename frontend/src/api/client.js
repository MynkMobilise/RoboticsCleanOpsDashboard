// The only place the UI gets data from. Two modes, picked by VITE_API_MODE:
//   mock (default): sample data generated in the browser, with a simulated live feed.
//   http:           the Express backend (backend/), see docs/api-contract.md.
// Views never call fetch directly, so switching to the real backend is a config change.

import { generateFleet } from '../mock/generateFleet.js';
import { simulateTick } from '../mock/simulator.js';
import { hydrate, applyLive } from '../domain/hydrate.js';

// Fleet data can stay on sample data while sign-in, tenants and robots use the real API,
// because the backend has no Keenon fleet endpoints yet. VITE_FLEET_MODE overrides VITE_API_MODE for fleet data only.
const MODE = import.meta.env.VITE_FLEET_MODE || import.meta.env.VITE_API_MODE || 'mock';
const BASE = import.meta.env.VITE_API_BASE || '/api';

async function get(path) {
  const res = await fetch(BASE + path, { headers: { Accept: 'application/json' }, credentials: 'include' });
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status} ${res.statusText}`);
  return res.json();
}

export const apiMode = MODE;

/** Loads the full fleet snapshot and returns the linked model. */
export async function loadFleet() {
  const dto = MODE === 'http' ? await get('/fleet') : generateFleet(new Date());
  return hydrate(dto);
}

/** Advances live state by one step (every 2 s). Mutates the model in place. */
export async function refreshLive(model) {
  if (MODE === 'http') applyLive(model, await get('/fleet/live'));
  else simulateTick(model);
}
