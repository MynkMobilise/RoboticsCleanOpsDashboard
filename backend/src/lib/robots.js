// Shared robot views and assignment helpers.

export const ROBOT_INCLUDE = {
  tenant: { select: { id: true, name: true, code: true } },
  site: { select: { id: true, name: true } },
};

const day = (d) => (d ? d.toISOString().slice(0, 10) : null);

export function robotView(r) {
  return {
    id: r.id, serialNo: r.serialNo, name: r.name, manufacturer: r.manufacturer, model: r.model, keenonDeviceId: r.keenonDeviceId,
    purchaseDate: day(r.purchaseDate), warrantyUntil: day(r.warrantyUntil), notes: r.notes, status: r.status,
    tenantId: r.tenantId, tenant: r.tenant || null, siteId: r.siteId, site: r.site || null,
    assignedAt: r.assignedAt, createdAt: r.createdAt, updatedAt: r.updatedAt,
  };
}

/** YYYY-MM-DD strings to Date for @db.Date columns; leaves undefined alone. */
export function dates(b) {
  const out = { ...b };
  for (const k of ['purchaseDate', 'warrantyUntil']) if (out[k] !== undefined) out[k] = out[k] ? new Date(`${out[k]}T00:00:00Z`) : null;
  return out;
}
