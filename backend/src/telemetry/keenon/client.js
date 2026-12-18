// Minimal HTTP client for the Keenon cloud API: gets and caches an access token, retries once on 401.
// Paths and field names are guesses until Keenon shares the API docs; change them in config.js / mapping.js.

import { keenonConfig } from './config.js';

let cached = null; // { token, until }

const fill = (path, vars) => path.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(vars[k] ?? ''));
const unwrap = (body) => {
  const d = body?.data ?? body?.result ?? body;
  return Array.isArray(d) ? d : Array.isArray(d?.list) ? d.list : Array.isArray(d?.records) ? d.records : Array.isArray(d?.items) ? d.items : d;
};

async function call(c, method, path, { body, auth = true } = {}) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), c.timeoutMs);
  try {
    const headers = { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) };
    if (auth) headers.Authorization = `Bearer ${await token(c)}`;
    const res = await fetch(c.base + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
    const data = await res.json().catch(() => null);
    // some APIs answer 200 with { code: 401 } or { success: false }
    const code = Number(data?.code ?? res.status);
    if (!res.ok || (data && data.success === false) || (code >= 400 && code < 600)) {
      const err = new Error(`Keenon ${method} ${path.split('?')[0]}: ${res.status}${data?.msg || data?.message ? ` ${data.msg || data.message}` : ''}`);
      err.status = res.status === 200 ? code : res.status;
      throw err;
    }
    return data;
  } finally { clearTimeout(timer); }
}

export async function token(c = keenonConfig(), force = false) {
  if (c.token) return c.token;
  if (!force && cached && cached.until > Date.now()) return cached.token;
  const d = await call(c, 'POST', c.tokenPath, { auth: false, body: { appId: c.appId, appSecret: c.appSecret, grant_type: 'client_credentials', client_id: c.appId, client_secret: c.appSecret } });
  const v = d?.data ?? d;
  const t = v?.access_token || v?.accessToken || v?.token;
  if (!t) throw new Error('Keenon token response had no access token');
  cached = { token: t, until: Date.now() + (Number(v.expires_in || v.expiresIn || 3600) - 60) * 1000 };
  return t;
}

async function get(c, path) {
  try { return await call(c, 'GET', path); } catch (e) {
    if (e.status !== 401 || c.token) throw e;
    await token(c, true);
    return call(c, 'GET', path);
  }
}

/** Raw status rows for the given Keenon device IDs. */
export async function robotStatus(deviceIds, c = keenonConfig()) {
  const out = [];
  for (let i = 0; i < deviceIds.length; i += 50) {
    const rows = unwrap(await get(c, fill(c.statusPath, { deviceIds: deviceIds.slice(i, i + 50).join(',') })));
    out.push(...(Array.isArray(rows) ? rows : rows ? [rows] : []));
  }
  return out;
}

/** Raw task rows for one device between two times. */
export async function robotTasks(deviceId, from, to, c = keenonConfig()) {
  const rows = unwrap(await get(c, fill(c.tasksPath, { deviceId, from: from.getTime(), to: to.getTime() })));
  return Array.isArray(rows) ? rows : [];
}

export const resetToken = () => { cached = null; };
