// Upkeep the site team records on a robot: parts cleaned or replaced, tanks emptied or refilled.
// Each record resets the matching counters in robot_states so the maintenance pages show the new state.

import { prisma } from '../db.js';

const LIFE = ['side', 'sweep', 'fiber', 'mop', 'scrub', 'stripF', 'stripR', 'hepa'];

/** What can be recorded for each component. */
export const UPKEEP = {
  fresh: { name: 'Fresh water tank', actions: ['REFILLED', 'CLEANED'] },
  sewage: { name: 'Sewage tank', actions: ['EMPTIED', 'CLEANED'] },
  dustbag: { name: 'Dust bag', actions: ['EMPTIED', 'REPLACED', 'CLEANED'] },
  battery: { name: 'Battery', actions: ['CLEANED'] },
  side: { name: 'Side brushes' }, sweep: { name: 'Sweeping brush' }, fiber: { name: 'Sweeping fibre brush' }, mop: { name: 'Dust mopping brush' },
  scrub: { name: 'Scrubber brush' }, stripF: { name: 'Front water suction rubber strip' }, stripR: { name: 'Rear water suction rubber strip' }, hepa: { name: 'HEPA filter' },
};
for (const k of LIFE) UPKEEP[k].actions = ['CLEANED', 'REPLACED'];

export const ACTION_PAST = { CLEANED: 'cleaned', REPLACED: 'replaced', EMPTIED: 'emptied', REFILLED: 'refilled' };

/** The robot_states fields to write for this action, or null when the robot has no state yet. */
export function stateChange(st, component, action) {
  if (!st) return null;
  const comps = structuredClone(st.components || {});
  const c = { ...(comps[component] || {}) };
  const data = {};
  if (action === 'CLEANED' || action === 'REPLACED') c.cleaned = 0;
  if (action === 'REPLACED' && LIFE.includes(component)) { c.used = 0; c.installed = 0; }
  if (component === 'dustbag' && (action === 'EMPTIED' || action === 'REPLACED')) data.dust = 0;
  if (component === 'sewage' && action === 'EMPTIED') data.dirtyWater = 0;
  if (component === 'fresh' && action === 'REFILLED') data.cleanWater = 100;
  comps[component] = c;
  return { ...data, components: comps };
}

export const logView = (l) => ({
  id: l.id, robotId: l.robotId, serialNo: l.robot?.serialNo, robotName: l.robot?.name || null,
  component: l.component, componentName: UPKEEP[l.component]?.name || l.component, action: l.action, note: l.note,
  by: l.byUser?.name || l.byName || null, at: l.at,
});

export const LOG_INCLUDE = { robot: { select: { serialNo: true, name: true } }, byUser: { select: { name: true } } };

export async function recordUpkeep(user, robot, { component, action, note }) {
  const st = await prisma.robotState.findUnique({ where: { robotId: robot.id } });
  const change = stateChange(st, component, action);
  const [log] = await prisma.$transaction([
    prisma.maintenanceLog.create({ data: { robotId: robot.id, tenantId: robot.tenantId, component, action, note: note || null, byUserId: user.id, byName: user.name }, include: LOG_INCLUDE }),
    ...(change ? [prisma.robotState.update({ where: { robotId: robot.id }, data: change })] : []),
  ]);
  return log;
}
