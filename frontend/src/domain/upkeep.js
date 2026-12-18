// Upkeep the site team records on a robot. Same rules as backend/src/lib/maintenance.js.

const LIFE = ['side', 'sweep', 'fiber', 'mop', 'scrub', 'stripF', 'stripR', 'hepa'];

/** Actions allowed per component, in button order. */
export const UPKEEP_ACTIONS = {
  fresh: ['REFILLED', 'CLEANED'], sewage: ['EMPTIED', 'CLEANED'], dustbag: ['EMPTIED', 'REPLACED', 'CLEANED'], battery: ['CLEANED'],
  ...Object.fromEntries(LIFE.map((k) => [k, ['CLEANED', 'REPLACED']])),
};
export const UPKEEP_LABEL = { CLEANED: 'Mark cleaned', REPLACED: 'Mark replaced', EMPTIED: 'Mark emptied', REFILLED: 'Mark refilled' };
export const UPKEEP_PAST = { CLEANED: 'Cleaned', REPLACED: 'Replaced', EMPTIED: 'Emptied', REFILLED: 'Refilled' };

/** Applies an action to a dashboard robot right away, so the page shows it before the next live update. */
export function applyUpkeep(r, k, action) {
  const o = (r.comp[k] = { ...(r.comp[k] || {}) });
  if (action === 'CLEANED' || action === 'REPLACED') o.cleaned = 0;
  if (action === 'REPLACED' && LIFE.includes(k)) { o.used = 0; o.installed = 0; }
  if (k === 'dustbag' && (action === 'EMPTIED' || action === 'REPLACED')) r.dust = 0;
  if (k === 'sewage' && action === 'EMPTIED') r.dirtyW = 0;
  if (k === 'fresh' && action === 'REFILLED') r.cleanW = 100;
}
