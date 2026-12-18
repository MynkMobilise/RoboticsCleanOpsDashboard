// Checks the Keenon settings in backend/.env: signs in, reads the status of every robot that has a Keenon
// device ID, and prints what the dashboard would make of it. Reads only; writes nothing.
// Run: npm run keenon:check            (or: npm run keenon:check -- DEVICE_ID ... to try specific IDs)

import { prisma } from '../src/db.js';
import { isConfigured, keenonConfig } from '../src/telemetry/keenon/config.js';
import { robotStatus, robotTasks, token } from '../src/telemetry/keenon/client.js';
import { robotFromKeenon, statusOf, taskFromKeenon } from '../src/telemetry/keenon/mapping.js';

const c = keenonConfig();
try {
  if (!isConfigured(c)) throw new Error('Set KEENON_API_BASE and KEENON_APP_ID + KEENON_APP_SECRET (or KEENON_ACCESS_TOKEN) in backend/.env first.');
  console.log(`API: ${c.base}`);
  await token(c);
  console.log('Sign-in: OK');
  const args = process.argv.slice(2);
  const robots = args.length ? args.map((d) => ({ serialNo: '(from command line)', keenonDeviceId: d }))
    : await prisma.robot.findMany({ where: { keenonDeviceId: { not: null } }, select: { serialNo: true, keenonDeviceId: true } });
  if (!robots.length) throw new Error('No robot has a Keenon device ID. Add one in the robot master (super admin > Robots), or pass IDs on the command line.');
  const rows = await robotStatus(robots.map((r) => r.keenonDeviceId), c);
  console.log(`Status rows returned: ${rows.length}`);
  if (rows[0]) console.log('First raw row:', JSON.stringify(rows[0], null, 2));
  const got = new Map(rows.map(robotFromKeenon).map((k) => [k.deviceId, k]));
  for (const r of robots) {
    const k = got.get(r.keenonDeviceId);
    console.log(`\n${r.serialNo} / ${r.keenonDeviceId}: ${k ? statusOf(k, c.stateMap) : 'NOT RETURNED'}`);
    if (k) console.log(JSON.stringify(k, null, 2));
  }
  const first = robots[0];
  const tasks = await robotTasks(first.keenonDeviceId, new Date(Date.now() - 2 * 864e5), new Date(), c);
  console.log(`\nTasks for ${first.keenonDeviceId}, last 2 days: ${tasks.length}`);
  if (tasks[0]) { console.log('First raw task:', JSON.stringify(tasks[0], null, 2)); console.log('Mapped:', JSON.stringify(taskFromKeenon(tasks[0], c.taskStatusMap), null, 2)); }
} catch (e) {
  console.error(`Keenon check failed: ${e.message}`);
  process.exitCode = 1;
} finally { await prisma.$disconnect(); }
