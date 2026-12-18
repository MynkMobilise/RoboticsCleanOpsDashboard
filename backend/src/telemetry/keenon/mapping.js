// Turns Keenon API rows into our telemetry fields. This is the one file to adjust once the real field names
// and enum values are known: each field lists the names we try, in order.

const pick = (o, names) => { for (const n of names) { const v = n.split('.').reduce((a, k) => a?.[k], o); if (v !== undefined && v !== null && v !== '') return v; } return undefined; };
const num = (v) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? undefined : Number(v));
const pct = (v) => { const n = num(v); return n === undefined ? undefined : n <= 1 && n > 0 && !Number.isInteger(n) ? n * 100 : n; };
const time = (v) => { if (v === undefined) return undefined; const n = Number(v); const d = Number.isFinite(n) ? new Date(n < 1e12 ? n * 1000 : n) : new Date(v); return Number.isNaN(d.getTime()) ? undefined : d; };
const truthy = (v) => v === true || v === 1 || /^(1|true|yes|online|on|charging)$/i.test(String(v ?? ''));

export const STATE_FIELDS = ['hardwareState', 'globalState', 'mainState', 'subState', 'childState'];

/** One robot status row → our fields. */
export function robotFromKeenon(raw) {
  const states = Object.fromEntries(STATE_FIELDS.map((k) => [k, pick(raw, [k, `state.${k}`, `status.${k}`])]).filter(([, v]) => v !== undefined));
  const online = pick(raw, ['onlineStatus', 'online', 'isOnline', 'connectStatus']);
  return {
    deviceId: String(pick(raw, ['deviceId', 'deviceSn', 'sn', 'robotSn', 'robotId', 'id']) ?? ''),
    online: online === undefined ? true : truthy(online),
    battery: pct(pick(raw, ['battery', 'batteryLevel', 'power', 'electricity', 'battery.level'])),
    charging: truthy(pick(raw, ['isCharging', 'charging', 'chargeStatus', 'battery.charging'])),
    x: num(pick(raw, ['positionX', 'x', 'position.x', 'pose.x'])),
    y: num(pick(raw, ['positionY', 'y', 'position.y', 'pose.y'])),
    mapId: pick(raw, ['mapId', 'mapID', 'map.id']),
    areaId: pick(raw, ['areaId', 'areaID', 'zoneId', 'area.id']),
    areaName: pick(raw, ['areaName', 'zoneName', 'area.name']),
    states,
    cleanWater: pct(pick(raw, ['cleanWaterLevel', 'cleanWater', 'freshWater', 'water.clean'])),
    dirtyWater: pct(pick(raw, ['dirtyWaterLevel', 'dirtyWater', 'sewage', 'water.dirty'])),
    dust: pct(pick(raw, ['dustBagLevel', 'dustBag', 'dust'])),
    cycles: num(pick(raw, ['chargeCycles', 'cycleCount', 'battery.cycles'])),
    firmware: pick(raw, ['firmwareVersion', 'softwareVersion', 'version']),
    mode: pick(raw, ['cleanMode', 'mode', 'task.mode']),
    progress: pct(pick(raw, ['taskProgress', 'progress', 'task.progress'])),
    taskId: pick(raw, ['taskId', 'task.id']),
    errorCode: (() => { const v = pick(raw, ['errorCode', 'faultCode', 'error.code', 'alarmCode']); return v === undefined || v === 0 || v === '0' ? null : String(v); })(),
    errorText: pick(raw, ['errorMsg', 'errorMessage', 'faultMsg', 'error.message', 'alarmMsg']),
    reportedAt: time(pick(raw, ['reportTime', 'updateTime', 'timestamp', 'time'])),
  };
}

/** Our status (cleaning | transit | idle | charging | fault | offline) from a mapped robot row. */
export function statusOf(k, stateMap = {}) {
  if (!k.online) return 'offline';
  for (const f of STATE_FIELDS) { const v = k.states[f]; if (v !== undefined && stateMap[`${f}:${v}`]) return stateMap[`${f}:${v}`]; }
  if (k.errorCode) return 'fault';
  if (k.charging) return 'charging';
  const text = STATE_FIELDS.map((f) => k.states[f]).filter((v) => v !== undefined && Number.isNaN(Number(v))).join(' ');
  if (/fault|error|alarm|abnormal|emergency/i.test(text)) return 'fault';
  if (/charg|dock/i.test(text)) return 'charging';
  if (/clean|work|wash|sweep|scrub|mop|vacuum/i.test(text)) return 'cleaning';
  if (/move|navig|transit|go|return|relocat/i.test(text)) return 'transit';
  return 'idle';
}

const TASK_RE = [[/finish|complete|done|success|end/i, 'completed'], [/miss|expire|skip/i, 'missed'], [/stop|cancel|abort|fail|interrupt|terminat/i, 'stopped'],
  [/run|clean|progress|execut|working|start/i, 'running'], [/wait|plan|pending|schedul|queue|creat/i, 'upcoming']];

/** One task row → our task fields (status: upcoming | running | completed | stopped | missed). */
export function taskFromKeenon(raw, statusMap = {}) {
  const st = pick(raw, ['status', 'taskStatus', 'state']);
  const status = statusMap[String(st)] || TASK_RE.find(([re]) => re.test(String(st ?? '')))?.[1] || 'upcoming';
  const startedAt = time(pick(raw, ['startTime', 'actualStartTime', 'beginTime']));
  const endedAt = time(pick(raw, ['endTime', 'finishTime', 'actualEndTime']));
  const scheduledAt = time(pick(raw, ['planTime', 'scheduleTime', 'scheduledTime', 'createTime'])) || startedAt || new Date();
  const durMin = num(pick(raw, ['durationMin'])) ?? ((num(pick(raw, ['duration', 'cleanTime', 'workTime'])) ?? 0) / 60 || (startedAt && endedAt ? (endedAt - startedAt) / 6e4 : 30));
  return {
    externalId: String(pick(raw, ['taskId', 'id', 'recordId', 'taskRecordId']) ?? ''),
    status, scheduledAt, startedAt: startedAt || null, endedAt: status === 'completed' || status === 'stopped' ? endedAt || null : null,
    durationMin: Math.max(1, Math.round(durMin)),
    areaM2: num(pick(raw, ['cleanArea', 'area', 'cleanedArea', 'areaM2'])) ?? null,
    areaId: pick(raw, ['areaId', 'zoneId']), areaName: pick(raw, ['areaName', 'zoneName', 'taskName']),
    mode: pick(raw, ['cleanMode', 'mode']) ?? null,
    reason: pick(raw, ['stopReason', 'reason', 'failReason', 'remark']) ?? null,
  };
}
