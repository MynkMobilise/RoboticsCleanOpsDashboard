// Telemetry store and the built-in simulator. Wipes robots, sites, users and tenants: ALLOW_TEST_DB_WIPE=1 npm test

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prisma } from '../src/db.js';
import { tick } from '../src/telemetry/simulator.js';
import { addToDay, dayDate, dayKey } from '../src/telemetry/store.js';

let acme, tower, mall, r1, r2, r3;
before(async () => {
  if (process.env.ALLOW_TEST_DB_WIPE !== '1') throw new Error('Refusing to wipe tables: set ALLOW_TEST_DB_WIPE=1 and use a throwaway DB_NAME.');
  await prisma.contract.deleteMany(); await prisma.robotAssignment.deleteMany(); await prisma.robot.deleteMany(); await prisma.site.deleteMany();
  await prisma.tenant.updateMany({ data: { createdById: null } });
  await prisma.user.deleteMany(); await prisma.tenant.deleteMany();
  acme = await prisma.tenant.create({ data: { name: 'Acme', code: 'acme' } });
  tower = await prisma.site.create({ data: { tenantId: acme.id, name: 'Tower', floors: 2 } });
  mall = await prisma.site.create({ data: { tenantId: acme.id, name: 'Mall', floors: 1 } });
  r1 = await prisma.robot.create({ data: { serialNo: 'T-1', tenantId: acme.id, siteId: tower.id } });
  r2 = await prisma.robot.create({ data: { serialNo: 'T-2', tenantId: acme.id, siteId: tower.id, status: 'MAINTENANCE' } });
  r3 = await prisma.robot.create({ data: { serialNo: 'T-3', tenantId: acme.id } }); // not at a site
});
after(() => prisma.$disconnect());

test('first tick places robots on placeholder maps and backfills 30 days', async () => {
  assert.equal(await tick(5), 2, 'only robots at a site');
  const maps = await prisma.siteMap.findMany({ where: { siteId: tower.id } });
  assert.equal(maps.length, 2);
  assert.ok(maps[0].zones.length >= 5);
  const s1 = await prisma.robotState.findUnique({ where: { robotId: r1.id } });
  const s2 = await prisma.robotState.findUnique({ where: { robotId: r2.id } });
  assert.notEqual(s1.mapKey, s2.mapKey, 'spread over floors');
  assert.equal(s2.status, 'offline', 'robots in maintenance are offline');
  assert.equal(await prisma.robotState.count({ where: { robotId: r3.id } }), 0);
  const days = await prisma.robotDailyStat.findMany({ where: { robotId: r1.id }, orderBy: { day: 'asc' } });
  assert.ok(days.length >= 30 && days.length <= 31, `got ${days.length} days`);
  assert.ok(days[0].completed > 0 && days[0].areaM2 > 0);
  assert.ok(await prisma.cleaningTask.count({ where: { robotId: r1.id, status: 'upcoming' } }) >= 1);
  assert.equal(await prisma.robotEvent.count({ where: { robotId: r1.id } }), 1);
  // every past day has task rows that add up to its totals
  const today = dayKey();
  for (const d of days.filter((x) => x.day.toISOString().slice(0, 10) !== today)) {
    const ts = await prisma.cleaningTask.findMany({ where: { robotId: r1.id, scheduledAt: { gte: new Date(d.day.getTime() - 864e5), lt: new Date(d.day.getTime() + 2 * 864e5) } } });
    const mine = ts.filter((t) => dayKey(t.scheduledAt) === d.day.toISOString().slice(0, 10));
    const n = (s) => mine.filter((t) => t.status === s).length;
    assert.deepEqual([mine.length, n('completed'), n('stopped'), n('missed')], [d.scheduled, d.completed, d.stopped, d.missed], `day ${d.day.toISOString()}`);
    assert.equal(Math.round(mine.reduce((a, t) => a + (t.areaM2 || 0), 0)), Math.round(d.areaM2));
  }
  // past days: battery used follows the 6 h runtime, and cleaning speed stays near the C40's rate
  const past = days.filter((x) => x.day.toISOString().slice(0, 10) !== today && x.runH > 0);
  for (const d of past) { assert.ok(Math.abs(d.batteryPct - (d.runH * 100) / 6) <= 1); assert.ok(d.areaM2 / d.runH > 500 && d.areaM2 / d.runH < 1100); }
});

test('task history is filled in for robots that only had daily totals', async () => {
  const { backfillTaskHistory } = await import('../src/telemetry/simulator.js');
  const old = (await prisma.cleaningTask.findMany({ where: { robotId: r1.id } })).filter((t) => dayKey(t.scheduledAt) < dayKey());
  await prisma.cleaningTask.deleteMany({ where: { id: { in: old.map((t) => t.id) } } });
  const robots = await prisma.robot.findMany({ where: { id: r1.id }, include: { state: true, site: true } });
  const maps = Object.fromEntries((await prisma.siteMap.findMany()).map((m) => [m.mapKey, m]));
  assert.equal(await backfillTaskHistory(robots, maps), old.length);
  assert.equal(await backfillTaskHistory(robots, maps), 0, 'runs once');
});

test('robots run scheduled tasks to completion and the day totals grow', async () => {
  // make a task due now, and let the robot run through it with large steps
  await prisma.robotState.update({ where: { robotId: r1.id }, data: { status: 'idle', battery: 95 } });
  await prisma.cleaningTask.updateMany({ where: { robotId: r1.id, status: 'upcoming' }, data: { scheduledAt: new Date(Date.now() - 1000), durationMin: 30 } });
  const before = await prisma.robotDailyStat.findUnique({ where: { robotId_day: { robotId: r1.id, day: dayDate() } } });
  let t = Date.now(), seen = new Set();
  for (let i = 0; i < 40; i += 1) {
    t += 60e3; await tick(60, new Date(t));
    seen.add((await prisma.robotState.findUnique({ where: { robotId: r1.id } })).status);
  }
  assert.ok(seen.has('transit') || seen.has('cleaning'), [...seen].join());
  assert.ok(await prisma.cleaningTask.count({ where: { robotId: r1.id, status: { in: ['completed', 'stopped'] }, startedAt: { not: null }, endedAt: { gt: new Date(Date.now()) } } }) >= 1);
  const after = await prisma.robotDailyStat.findUnique({ where: { robotId_day: { robotId: r1.id, day: dayDate(new Date(t)) } } });
  if (dayKey(new Date(t)) === dayKey()) assert.ok(after.runH > (before?.runH || 0));
  assert.ok(await prisma.robotEvent.count({ where: { robotId: r1.id } }) > 2);
});

test('a robot moved to another site is docked there; unmapped robots stop', async () => {
  await prisma.robot.update({ where: { id: r1.id }, data: { siteId: mall.id } });
  await tick(5);
  const s = await prisma.robotState.findUnique({ where: { robotId: r1.id } });
  assert.equal(s.siteId, mall.id);
  assert.match(s.mapKey, new RegExp(`^MAP-S${mall.id}-`));
  assert.equal(s.status, 'idle');
  assert.equal(await prisma.cleaningTask.count({ where: { robotId: r1.id, status: 'running' } }), 0);
  await prisma.robot.update({ where: { id: r1.id }, data: { siteId: null } });
  assert.equal(await tick(5), 1);
});

test('addToDay creates then increments a day row', async () => {
  const day = dayDate(new Date('2026-01-05T10:00:00Z'));
  await addToDay(r3.id, day, { completed: 1, areaM2: 100 });
  await addToDay(r3.id, day, { completed: 2, areaM2: 50, missed: 0 });
  const row = await prisma.robotDailyStat.findUnique({ where: { robotId_day: { robotId: r3.id, day } } });
  assert.deepEqual([row.completed, row.areaM2, row.missed], [3, 150, 0]);
});

test('CSV exports cover the tenant only, with a date range', async () => {
  const { createApp } = await import('../src/app.js');
  const { hashPassword } = await import('../src/auth.js');
  await prisma.user.create({ data: { email: 'ops@acme.test', name: 'Ops', role: 'TENANT_USER', tenantId: acme.id, passwordHash: await hashPassword('secret123') } });
  const server = createApp().listen(0), base = `http://localhost:${server.address().port}/api`;
  try {
    const login = await fetch(`${base}/auth/tenant/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ops@acme.test', password: 'secret123' }) });
    const Cookie = login.headers.get('set-cookie').split(';')[0];
    const get = (p) => fetch(base + p, { headers: { Cookie } });
    const d = await get('/tenant/reports/daily.csv');
    assert.equal(d.status, 200);
    assert.match(d.headers.get('content-disposition'), /daily-robot-stats_\d{4}-\d{2}-\d{2}_to_/);
    const lines = (await d.text()).trim().split('\r\n');
    assert.match(lines[0], /^\ufeff?Date,Robot,Serial no\.,Site/);
    assert.ok(lines.length > 30, `rows: ${lines.length}`);
    assert.ok(lines.slice(1).every((l) => /,T-[12],/.test(l)));
    const t = await (await get('/tenant/reports/tasks.csv')).text();
    assert.match(t, /Work order,Robot/);
    assert.ok(t.split('\r\n').length > 2);
    assert.equal((await get('/tenant/reports/faults.csv')).status, 200);
    // one robot only
    const one = (await (await get(`/tenant/reports/daily.csv?robot=${r1.id}`)).text()).trim().split('\r\n').slice(1);
    assert.ok(one.length >= 30 && one.every((l) => /,T-1,/.test(l)));
    // the task log as JSON, for the dashboard's task completion report
    const log = await (await get('/tenant/reports/tasks?days=7')).json();
    assert.ok(log.tasks.length > 10 && !log.truncated);
    assert.ok(log.tasks.every((t) => /^T\d+$/.test(t.id) && ['T-1', 'T-2'].includes(t.rid) && dayKey(new Date(t.sched)) >= log.from));
    assert.ok(new Date(log.tasks[0].sched) >= new Date(log.tasks.at(-1).sched), 'newest first');
    const mine = await (await get('/tenant/reports/tasks?days=30&robot=t-1')).json();
    assert.ok(mine.tasks.length > log.tasks.filter((t) => t.rid === 'T-1').length && mine.tasks.every((t) => t.rid === 'T-1'));
    assert.equal((await get('/tenant/reports/tasks?days=0')).status, 400);
    assert.equal((await get('/tenant/reports/daily.csv?from=2026-05-01&to=2026-04-01')).status, 400);
    assert.equal((await get('/tenant/reports/daily.csv?from=2024-01-01&to=2026-04-01')).status, 400);
  } finally { server.close(); }
});

test('upkeep resets parts and tanks, is logged, and days roll the counters', async () => {
  const { createApp } = await import('../src/app.js');
  const server = createApp().listen(0), base = `http://localhost:${server.address().port}/api`;
  try {
    const login = await fetch(`${base}/auth/tenant/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ops@acme.test', password: 'secret123' }) });
    const Cookie = login.headers.get('set-cookie').split(';')[0];
    const post = (p, b) => fetch(base + p, { method: 'POST', headers: { Cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    await prisma.robotState.update({ where: { robotId: r1.id }, data: { dust: 90, dirtyWater: 70, components: { side: { cleaned: 9, used: 190, installed: 40 }, dustbag: { cleaned: 3 } } } });

    let res = await post(`/tenant/robots/${r1.id}/maintenance`, { component: 'side', action: 'REPLACED', note: 'New pair fitted' });
    assert.equal(res.status, 201);
    const { entry } = await res.json();
    assert.equal(entry.componentName, 'Side brushes');
    assert.equal(entry.by, 'Ops');
    assert.equal((await post(`/tenant/robots/${r1.id}/maintenance`, { component: 'dustbag', action: 'EMPTIED' })).status, 201);
    assert.equal((await post(`/tenant/robots/${r1.id}/maintenance`, { component: 'side', action: 'EMPTIED' })).status, 400);
    assert.equal((await post(`/tenant/robots/${r1.id}/maintenance`, { component: 'wheel', action: 'CLEANED' })).status, 400);
    assert.equal((await post(`/tenant/robots/999999/maintenance`, { component: 'side', action: 'CLEANED' })).status, 404);

    let st = await prisma.robotState.findUnique({ where: { robotId: r1.id } });
    assert.deepEqual(st.components.side, { cleaned: 0, used: 0, installed: 0 });
    assert.equal(st.dust, 0);
    assert.equal(st.dirtyWater, 70);

    const list = await (await fetch(`${base}/tenant/maintenance?robotId=${r1.id}`, { headers: { Cookie } })).json();
    assert.equal(list.entries.length, 2);
    assert.equal(list.entries[1].note, 'New pair fitted');
    assert.equal(await prisma.auditLog.count({ where: { action: 'UPKEEP_RECORDED', entityId: r1.id } }), 2);

    // the simulator's next step rolls a new day over every part
    await prisma.robot.update({ where: { id: r1.id }, data: { siteId: mall.id } });
    const yesterday = dayKey(new Date(Date.now() - 864e5));
    await prisma.robotState.update({ where: { robotId: r1.id }, data: { sim: { ...(st.sim || {}), day: yesterday } } });
    await tick(1);
    st = await prisma.robotState.findUnique({ where: { robotId: r1.id } });
    assert.equal(st.components.side.cleaned, 1);
    assert.equal(st.components.side.installed, 1);
    assert.equal(st.components.dustbag.cleaned, 4);
  } finally { server.close(); }
});
