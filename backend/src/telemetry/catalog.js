// Reference data for telemetry: Keenon C40 fault codes, cleaning modes, tracked components,
// placeholder floor plans for sites that have no Keenon map yet, and floor-map geometry.
// Matches frontend/src/domain/constants.js and frontend/src/domain/geometry.js.

export const FAULT_TYPES = [['E-1021', 'Robot stuck / wheel slip'], ['E-1107', 'LiDAR obstructed'], ['E-2003', 'Dirty-water tank full'], ['E-2001', 'Clean-water tank empty'],
  ['E-3010', 'Roller brush jammed'], ['E-0001', 'Emergency stop pressed'], ['E-1204', 'Localisation lost'], ['E-4002', 'Charging dock not found']];

export const MODES = ['Scrub + sweep', 'Vacuum', 'Sweep', 'Dust push'];

/** Components with a rated life in running hours (life); the rest are tanks and the battery. */
export const COMPS = [
  { k: 'fresh' }, { k: 'sewage' }, { k: 'dustbag' }, { k: 'battery' },
  { k: 'side', life: 200 }, { k: 'sweep', life: 300 }, { k: 'fiber', life: 300 }, { k: 'mop', life: 300 },
  { k: 'scrub', life: 300 }, { k: 'stripF', life: 300 }, { k: 'stripR', life: 200 }, { k: 'hepa', life: 600 },
];

/** Placeholder floor plans (60 x 36 m): [zone name, x, y, w, h]. */
export const TEMPLATES = {
  office: [['Reception Lobby', 2, 2, 18, 12], ['Lift Lobby', 22, 2, 10, 12], ['Cafeteria', 34, 2, 24, 12], ['Main Corridor', 2, 16, 56, 5], ['Open Office West', 2, 23, 22, 11], ['Meeting Suite', 26, 23, 12, 11], ['Open Office East', 40, 23, 18, 11]],
  care: [['Reception', 2, 2, 16, 13], ['Waiting Hall', 20, 2, 20, 13], ['Pharmacy', 42, 2, 16, 13], ['Central Corridor', 2, 17, 56, 5], ['Ward Corridor A', 2, 24, 27, 10], ['Ward Corridor B', 31, 24, 27, 10]],
  atrium: [['Atrium', 2, 2, 26, 15], ['Food Court', 30, 2, 28, 15], ['Service Corridor', 2, 19, 56, 4], ['Retail Arcade', 2, 25, 36, 9], ['Back of House', 40, 25, 18, 9]],
};
export const TEMPLATE_ORDER = ['office', 'atrium', 'office', 'care'];

/** Boustrophedon (lawn-mower) cleaning position inside a zone for progress t in [0,1]. */
export function cleanPos(z, t) {
  const rows = Math.max(2, Math.floor((z.h - 2.4) / 1.6) + 1);
  const u = Math.min(0.9999, Math.max(0, t)) * rows, ri = Math.floor(u), f = u - ri, x0 = z.x + 1.3, x1 = z.x + z.w - 1.3;
  return { x: ri % 2 ? x1 - (x1 - x0) * f : x0 + (x1 - x0) * f, y: z.y + 1.3 + ((z.h - 2.6) * ri) / (rows - 1) };
}
export const dockPos = (map, slot) => ({ x: map.dockX - slot * 2.8, y: map.dockY });
