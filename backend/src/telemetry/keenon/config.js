// Keenon cloud API settings, all from backend/.env. Nothing here is a secret by itself; the app ID and
// secret are only read from the environment and never written to logs or the database.

const env = process.env;
const json = (v, name) => { if (!v) return {}; try { return JSON.parse(v); } catch { console.warn(`[keenon] ${name} is not valid JSON, ignored`); return {}; } };

export function keenonConfig() {
  return {
    base: (env.KEENON_API_BASE || '').replace(/\/+$/, ''),
    appId: env.KEENON_APP_ID || '',
    appSecret: env.KEENON_APP_SECRET || '',
    /** A fixed token, if Keenon issues one instead of an app ID and secret. */
    token: env.KEENON_ACCESS_TOKEN || '',
    tokenPath: env.KEENON_TOKEN_PATH || '/oauth/token',
    /** Status of many robots in one call; {deviceIds} is replaced by a comma-separated list. */
    statusPath: env.KEENON_STATUS_PATH || '/robots/status?deviceIds={deviceIds}',
    /** Task history of one robot; {deviceId}, {from} and {to} (epoch ms) are filled in. */
    tasksPath: env.KEENON_TASKS_PATH || '/robots/{deviceId}/tasks?startTime={from}&endTime={to}',
    timeoutMs: Number(env.KEENON_TIMEOUT_MS || 10000),
    taskSeconds: Number(env.KEENON_TASK_SECONDS || 60),
    offlineAfterSeconds: Number(env.KEENON_OFFLINE_AFTER_SECONDS || 120),
    /** Robot positions: map metres = raw * scale + offset. */
    posScale: Number(env.KEENON_POS_SCALE || 1), posX0: Number(env.KEENON_POS_X0 || 0), posY0: Number(env.KEENON_POS_Y0 || 0),
    /** Overrides for state and task status values, e.g. {"mainState:3":"cleaning"} and {"2":"completed"}. */
    stateMap: json(env.KEENON_STATE_MAP, 'KEENON_STATE_MAP'),
    taskStatusMap: json(env.KEENON_TASK_STATUS_MAP, 'KEENON_TASK_STATUS_MAP'),
    /** Keep simulating robots that have no Keenon device ID yet (mixed roll-out). */
    simulateUnlinked: env.KEENON_SIMULATE_UNLINKED === '1',
  };
}

export const isConfigured = (c = keenonConfig()) => Boolean(c.base && (c.token || (c.appId && c.appSecret)));
