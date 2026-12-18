// Keenon source against a fake Keenon API. Wipes robots, sites, users and tenants: ALLOW_TEST_DB_WIPE=1 npm test

import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { prisma } from '../src/db.js';

let server, acme, site, r1, r2, calls = [], status = {}, tasks = [];
let tick, mapping;
before(async () => {
  if (process.env.ALLOW_TEST_DB_WIPE !== '1') throw new Error('Refusing to wipe tables: set ALLOW_TEST_DB_WIPE=1 and use a throwaway DB_NAME.');
  server = http.createServer((req, res) => {
    calls.push(`${req.method} ${req.url}`);
    const send = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/oauth/token') return send({ code: 0, data: { access_token: 'tok-1', expires_in: 7200 } });
    if (req.headers.authorization !== 'Bearer tok-1') return send({ code: 401, msg: 'bad token' }, 401);
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/robots/status') return send({ code: 0, data: u.searchParams.get('deviceIds').split(',').filter((d) => status[d]).map((d) => ({ deviceId: d, ...status[d] })) });
    const m = u.pathname.match(/^\/robots\/(.+)\/tasks$/);
    if (m) return send({ code: 0, data: { list: tasks.filter((t) => t.device === m[1]) } });
    send({ code: 404 }, 404);
  }).listen(0);
  Object.assign(process.env, { KEENON_API_BASE: `http://localhost:${server.address().port}`, KEENON_APP_ID: 'app', KEENON_APP_SECRET: 'secret', KEENON_TASK_SECONDS: '0' });
  ({ tick } = await import('../src/telemetry/keenon/source.js'));
  mapping = await import('../src/telemetry/keenon/mapping.js');

  await prisma.contract.deleteMany(); await prisma.robotAssignment.deleteMany(); await prisma.robot.deleteMany(); await prisma.site.deleteMany();
  await prisma.tenant.updateMany({ data: { createdById: null } });
  await prisma.user.deleteMany(); await prisma.tenant.deleteMany();
  acme = await prisma.tenant.create({ data: { name: 'Acme', code: 'acme' } });
  site = await prisma.site.create({ data: { tenantId: acme.id, name: 'Tower', floors: 1 } });
  r1 = await prisma.robot.create({ data: { serialNo: 'K-1', keenonDeviceId: 'DEV-1', tenantId: acme.id, siteId: site.id } });
  r2 = await prisma.robot.create({ data: { serialNo: 'K-2', keenonDeviceId: 'DEV-2', tenantId: acme.id, siteId: site.id } });
  await prisma.robot.create({ data: { serialNo: 'K-3', tenantId: acme.id, siteId: site.id } }); // no device ID: not polled
});
after(async () => { server?.close(); await prisma.$disconnect(); });

test('mapping reads common field names and guesses the status', () => {
  const k = mapping.robotFromKeenon({ sn: 'A', onlineStatus: 1, batteryLevel: 0.42, mainState: 'CLEANING', positionX: 3, positionY: 4, errorCode: 0 });
  assert.equal(k.deviceId, 'A'); assert.equal(Math.round(k.battery), 42); assert.equal(k.errorCode, null);
  assert.equal(mapping.statusOf(k), 'cleaning');
  assert.equal(mapping.statusOf({ ...k, online: false }), 'offline');
  assert.equal(mapping.statusOf({ ...k, states: { mainState: 3 } }, { 'mainState:3': 'charging' }), 'charging');
  const t = mapping.taskFromKeenon({ taskId: 9, status: 'FINISHED', startTime: 1760000000000, endTime: 1760001800000, cleanArea: 250 });
  assert.equal(t.status, 'completed'); assert.equal(t.durationMin, 30); assert.equal(t.areaM2, 250);
});

test('a poll stores live state, opens and closes faults, and syncs tasks', async () => {
  status = {
    'DEV-1': { onlineStatus: 1, battery: 80, mainState: 'CLEANING', positionX: 10, positionY: 8, cleanWaterLevel: 70, dirtyWaterLevel: 20, dustBagLevel: 10, chargeCycles: 12, firmwareVersion: '2.3.1' },
    'DEV-2': { onlineStatus: 1, battery: 55, mainState: 'ERROR', errorCode: 'E-2003', errorMsg: 'Dirty-water tank full' },
  };
  const now = Date.now();
  tasks = [
    { device: 'DEV-1', taskId: 'kt-1', status: 'FINISHED', planTime: now - 3 * 36e5, startTime: now - 3 * 36e5, endTime: now - 2.5 * 36e5, cleanArea: 300 },
    { device: 'DEV-1', taskId: 'kt-2', status: 'RUNNING', planTime: now - 6e5, startTime: now - 6e5 },
  ];
  assert.equal(await tick(5), 2);
  assert.ok(calls.includes('POST /oauth/token'));
  const s1 = await prisma.robotState.findUnique({ where: { robotId: r1.id } });
  assert.equal(s1.status, 'cleaning'); assert.equal(s1.battery, 80); assert.equal(s1.x, 10); assert.equal(s1.cleanWater, 70); assert.equal(s1.firmware, '2.3.1');
  assert.deepEqual(s1.keenonStates, { mainState: 'CLEANING' });
  assert.match(s1.mapKey, new RegExp(`^MAP-S${site.id}-`));
  const s2 = await prisma.robotState.findUnique({ where: { robotId: r2.id } });
  assert.equal(s2.status, 'fault');
  const f = await prisma.robotFault.findUnique({ where: { id: s2.faultId } });
  assert.equal(f.code, 'E-2003'); assert.equal(f.open, true);
  assert.equal(await prisma.cleaningTask.count({ where: { robotId: r1.id } }), 2);
  const day = await prisma.robotDailyStat.findMany({ where: { robotId: r1.id } });
  assert.equal(day.reduce((a, d) => a + d.completed, 0), 1);
  assert.equal(day.reduce((a, d) => a + d.areaM2, 0), 300);

  // next poll: fault cleared, task finished, robot 1 stops reporting but is not offline yet
  status['DEV-2'] = { onlineStatus: 1, battery: 54, mainState: 'IDLE' };
  tasks[1] = { ...tasks[1], status: 'FINISHED', endTime: Date.now(), cleanArea: 120 };
  delete status['DEV-1'];
  await tick(5);
  assert.equal((await prisma.robotFault.findUnique({ where: { id: f.id } })).open, false);
  assert.equal((await prisma.robotState.findUnique({ where: { robotId: r2.id } })).status, 'idle');
  assert.equal((await prisma.cleaningTask.findUnique({ where: { externalId: 'kt-2' } })).status, 'completed');
  const total = (await prisma.robotDailyStat.findMany({ where: { robotId: r1.id } })).reduce((a, d) => a + d.areaM2, 0);
  assert.equal(total, 420);
  assert.equal((await prisma.robotState.findUnique({ where: { robotId: r1.id } })).status, 'cleaning');

  // quiet for longer than KEENON_OFFLINE_AFTER_SECONDS: offline
  await prisma.robotState.update({ where: { robotId: r1.id }, data: { lastSeenAt: new Date(Date.now() - 10 * 6e4) } });
  await tick(5);
  assert.equal((await prisma.robotState.findUnique({ where: { robotId: r1.id } })).status, 'offline');
});

test('the fleet snapshot reports the keenon source', async () => {
  process.env.TELEMETRY_SOURCE = 'keenon';
  const { fleetSnapshot } = await import('../src/lib/fleetSnapshot.js');
  const snap = await fleetSnapshot(acme.id);
  assert.equal(snap.telemetry, 'keenon');
  assert.equal(snap.ROBOTS?.length ?? snap.robots.length, 2);
  delete process.env.TELEMETRY_SOURCE;
});
