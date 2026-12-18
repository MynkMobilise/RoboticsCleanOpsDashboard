// Shared constants: colours, status labels, navigation and reference data.

export const C = {
  navy: '#002A64', cyan: '#00A8CC', sky: '#8FD8E8', blue: '#3F6FB5',
  ok: '#1FA971', warn: '#E9A019', bad: '#D9443F', off: '#9AA7B8',
};

/** Display labels for robot, task and fault states. */
export const STL = {
  cleaning: 'Cleaning', transit: 'Heading to zone', idle: 'Idle', charging: 'Charging', fault: 'Fault', offline: 'Offline',
  completed: 'Completed', running: 'Running', upcoming: 'Upcoming', stopped: 'Stopped', missed: 'Missed', open: 'Open', resolved: 'Resolved',
};

/** Robot status -> chart colour. Order is also the legend/filter order. */
export const STC = { cleaning: C.cyan, transit: C.blue, idle: C.ok, charging: C.warn, fault: C.bad, offline: C.off };
export const ROBOT_STATUSES = Object.keys(STC);

/**
 * Placeholder mapping from dashboard status to the five Keenon state fields
 * (hardwareState, globalState, mainState, subState, childState).
 * TODO(BRD open question): replace once Keenon confirms the real enumerations.
 */
export const STATES = {
  cleaning: ['NORMAL', 'WORKING', 'CLEAN_TASK', 'CLEANING', 'SCRUB_SWEEP'],
  transit: ['NORMAL', 'WORKING', 'CLEAN_TASK', 'NAVIGATING', 'PATH_PLANNING'],
  idle: ['NORMAL', 'STANDBY', 'IDLE', 'WAITING', 'NONE'],
  charging: ['NORMAL', 'CHARGING', 'CHARGE', 'DOCKED', 'CHARGING'],
  fault: ['ABNORMAL', 'ERROR', 'FAULT', 'STOPPED', 'ALARM'],
  offline: ['UNKNOWN', 'OFFLINE', 'UNKNOWN', 'UNKNOWN', 'UNKNOWN'],
};

export const MODES = ['Scrub + sweep', 'Vacuum', 'Sweep', 'Dust push'];

/** Keenon C40 parts tracked on the maintenance pages. life = rated hours, mo = rated months. */
export const COMPS = [
  { k: 'fresh', n: 'Fresh water tank', s: 'Fresh water', spec: '16 L capacity' },
  { k: 'sewage', n: 'Sewage tank', s: 'Sewage', spec: '14 L capacity' },
  { k: 'dustbag', n: 'Dust bag', s: 'Dust bag', spec: '8 L capacity' },
  { k: 'battery', n: 'Battery', s: 'Battery', spec: '50 Ah' },
  { k: 'side', n: 'Side brushes (2)', s: 'Side brushes', life: 200, mo: 2 },
  { k: 'sweep', n: 'Sweeping brush', s: 'Sweeping brush', life: 300, mo: 3 },
  { k: 'fiber', n: 'Sweeping fibre brush', s: 'Fibre brush', life: 300, mo: 3 },
  { k: 'mop', n: 'Dust mopping brush', s: 'Mopping brush', life: 300, mo: 3 },
  { k: 'scrub', n: 'Scrubber brush', s: 'Scrubber brush', life: 300, mo: 3 },
  { k: 'stripF', n: 'Front water suction rubber strip', s: 'Front strip', life: 300, mo: 3 },
  { k: 'stripR', n: 'Rear water suction rubber strip', s: 'Rear strip', life: 200, mo: 2 },
  { k: 'hepa', n: 'HEPA filter', s: 'HEPA filter', life: 600, mo: 6 },
];
export const CB = Object.fromEntries(COMPS.map((c) => [c.k, c]));

export const RANGES = [
  { id: 1, label: 'Today', long: 'Today' },
  { id: 7, label: '7 days', long: 'Last 7 days' },
  { id: 30, label: '30 days', long: 'Last 30 days' },
];

/** Side navigation: [group, [[route id, title, subtitle, icon]]] */
export const NAV = [
  ['Monitor', [
    ['overview', 'Overview', 'Fleet status at a glance', 'grid'],
    ['live-map', 'Live tracking', 'Robot positions on the floor map', 'radar'],
    ['fleet', 'Robot fleet', 'Every robot and its current state', 'robot'],
    ['sites', 'Site comparison', 'Performance across all sites', 'building'],
  ]],
  ['Reports', [
    ['rep-utilization', 'Robot utilization', 'How robot hours are spent', 'gauge'],
    ['rep-cleaning', 'Cleaning performance', 'Area cleaned and productivity', 'sparkle'],
    ['rep-tasks', 'Task completion', 'Completed, stopped and missed tasks', 'check'],
    ['rep-battery', 'Battery consumption', 'Charge levels, cycles and low-battery stops', 'battery'],
    ['rep-uptime', 'Connectivity and uptime', 'Online time and disconnects', 'wifi'],
    ['rep-faults', 'Fault and downtime', 'Faults, downtime and reliability', 'alert'],
    ['rep-coverage', 'Floor-wise coverage', 'Cleaning coverage by floor and zone', 'layers'],
    ['rep-robots', 'Robot-wise performance', 'Scorecard for each robot', 'medal'],
    ['rep-schedule', 'Scheduled vs completed', 'Plan against actual execution', 'calendar'],
    ['rep-export', 'Download data', 'Daily stats, tasks and faults as CSV for any period', 'download'],
  ]],
  ['Maintenance', [
    ['components', 'Component lifecycle', 'Remaining life of every robot part', 'tool'],
    ['water', 'Water tanks', 'Fresh water, sewage and dust bag levels', 'drop'],
    ['contracts', 'AMC and CMC contracts', 'Maintenance cover, validity and expiry', 'shield'],
  ]],
  ['Setup', [
    ['my-sites', 'Sites & robots', 'Your sites and which robots work at each', 'pin'],
    ['team', 'Team', 'People in your organisation and what they can do', 'users', { adminOnly: true }],
    ['activity', 'Activity log', 'Who changed what in your organisation, and when', 'shield'],
    ['profile', 'My profile', 'Your details and password', 'user'],
  ]],
  ['Build', [
    ['data-map', 'API data mapping', 'Which Keenon fields feed which widget', 'plug'],
  ]],
];
export const VIEWS = Object.fromEntries(NAV.flatMap((g) => g[1]).map((v) => [v[0], { id: v[0], title: v[1], sub: v[2], icon: v[3] }]));
