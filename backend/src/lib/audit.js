// Audit log: who did what, and when. Call audit(req, {...}) after a change has been saved.
// Writing the log never breaks the request: a failure is printed to the server log instead.

import { prisma } from '../db.js';

const SECRET = /password|token|hash/i;

/** { field: [before, after] } for the fields in `next` that differ from `cur`. Secrets show as "changed". */
export function changes(cur, next, keys = Object.keys(next)) {
  const out = {};
  for (const k of keys) {
    if (next[k] === undefined) continue;
    const a = norm(cur?.[k]), b = norm(next[k]);
    if (a === b) continue;
    out[k] = SECRET.test(k) ? 'changed' : [a, b];
  }
  return out;
}
const norm = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null || v === '' ? null : typeof v === 'object' ? JSON.stringify(v) : v);

/**
 * entry: { action, entityType, entityId?, entityLabel?, tenantId?, summary, details?, actor? }
 * The actor is the signed-in user unless entry.actor is given ({ id, name, role } or null for the system).
 */
export async function audit(req, entry) {
  const actor = entry.actor !== undefined ? entry.actor : req?.user;
  const details = entry.details && Object.keys(entry.details).length ? entry.details : undefined;
  try {
    await prisma.auditLog.create({
      data: {
        actorId: actor?.id ?? null, actorName: actor?.name ?? (actor === null ? 'System' : null), actorRole: actor?.role ?? null,
        tenantId: entry.tenantId ?? null, action: entry.action, entityType: entry.entityType, entityId: entry.entityId ?? null,
        entityLabel: entry.entityLabel ? String(entry.entityLabel).slice(0, 150) : null, summary: String(entry.summary).slice(0, 300),
        details, ip: req?.ip ? String(req.ip).replace(/^::ffff:/, '').slice(0, 45) : null,
      },
    });
  } catch (e) {
    console.error('[audit] could not write entry:', entry.action, e.message);
  }
}
