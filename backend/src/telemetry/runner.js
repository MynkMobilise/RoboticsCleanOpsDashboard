// Starts the telemetry source picked by TELEMETRY_SOURCE: simulator (default), keenon, or off.
// Runs one step every TELEMETRY_TICK_SECONDS (default 5) and never lets one failed step stop the loop.

import { tick as simTick } from './simulator.js';
import { tick as keenonTick } from './keenon/source.js';
import { isConfigured } from './keenon/config.js';

export function startTelemetry({ source = process.env.TELEMETRY_SOURCE || 'simulator', seconds = Number(process.env.TELEMETRY_TICK_SECONDS || 5) } = {}) {
  if (source === 'off') { console.log('[telemetry] off (TELEMETRY_SOURCE=off)'); return null; }
  if (source === 'keenon' && !isConfigured()) {
    console.warn('[telemetry] TELEMETRY_SOURCE=keenon but KEENON_API_BASE and KEENON_APP_ID/KEENON_APP_SECRET (or KEENON_ACCESS_TOKEN) are not set: telemetry is off');
    return null;
  }
  const sources = { simulator: simTick, keenon: keenonTick };
  const run = sources[source];
  if (!run) { console.warn(`[telemetry] unknown TELEMETRY_SOURCE "${source}", telemetry is off`); return null; }
  console.log(`[telemetry] ${source}, every ${seconds} s`);
  let busy = false, last = Date.now();
  const id = setInterval(async () => {
    if (busy) return;
    busy = true;
    const now = Date.now(), dt = Math.min(120, (now - last) / 1000);
    last = now;
    try { await run(dt, new Date(now)); } catch (e) { console.warn('[telemetry] step failed:', e.message); }
    busy = false;
  }, seconds * 1000);
  id.unref?.();
  return () => clearInterval(id);
}
