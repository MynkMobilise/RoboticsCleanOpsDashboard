// Emails reminders before AMC/CMC contracts end: 60, 30 and 7 days before, and on the end date.
// Each reminder goes once per contract (contracts.alerted_at_days); moving the end date re-arms them.
// Recipients: every active super admin, and the tenant's active admins who have set a password.

import { prisma } from '../db.js';
import { config } from '../config.js';
import { sendMail } from './mailer.js';
import { contractExpiryEmail } from './emails.js';
import { contractState, today } from './contracts.js';
import { audit } from './audit.js';

export const ALERT_DAYS = [60, 30, 7, 0];
const DAY = 864e5;

/** The reminder due for this many days left: the smallest step at or above it, or null when none is due. */
export const stageFor = (daysLeft) => (daysLeft < -7 ? null : ALERT_DAYS.filter((d) => daysLeft <= d).at(-1) ?? null);

export async function runContractAlerts(now = new Date()) {
  const t = today(now);
  const due = await prisma.contract.findMany({
    where: { startDate: { lte: t }, endDate: { gte: new Date(t.getTime() - 7 * DAY), lte: new Date(t.getTime() + ALERT_DAYS[0] * DAY) } },
    include: { tenant: { select: { id: true, name: true, status: true } }, _count: { select: { robots: true } } },
  });
  let sent = 0;
  if (!due.length) return { checked: 0, sent };
  const supers = await prisma.user.findMany({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' }, select: { id: true, name: true, email: true } });
  for (const c of due) {
    const { daysLeft } = contractState(c, now);
    const stage = stageFor(daysLeft);
    if (stage == null || (c.alertedAt != null && c.alertedAt <= stage)) continue;
    // Claim the reminder first so two servers (or overlapping runs) do not both send it.
    const claimed = await prisma.contract.updateMany({ where: { id: c.id, OR: [{ alertedAt: null }, { alertedAt: { gt: stage } }] }, data: { alertedAt: stage } });
    if (!claimed.count) continue;
    const admins = c.tenant.status === 'ACTIVE'
      ? await prisma.user.findMany({ where: { tenantId: c.tenantId, role: 'TENANT_ADMIN', status: 'ACTIVE', passwordHash: { not: null } }, select: { id: true, name: true, email: true } })
      : [];
    const base = { contractNo: c.contractNo, type: c.type, tenantName: c.tenant.name, endDate: c.endDate, daysLeft, robotCount: c._count.robots };
    for (const u of supers) {
      const m = contractExpiryEmail({ ...base, name: u.name, url: `${config.appUrl}/admin/contracts?open=${c.id}` });
      await sendMail({ to: u.email, ...m, template: 'CONTRACT_EXPIRY', userId: u.id, tenantId: c.tenantId });
      sent++;
    }
    for (const u of admins) {
      const m = contractExpiryEmail({ ...base, name: u.name, url: `${config.appUrl}/login`, forTenant: true });
      await sendMail({ to: u.email, ...m, template: 'CONTRACT_EXPIRY', userId: u.id, tenantId: c.tenantId });
      sent++;
    }
    await audit(null, {
      action: 'CONTRACT_REMINDER_SENT', entityType: 'CONTRACT', entityId: c.id, entityLabel: c.contractNo, tenantId: c.tenantId, actor: null,
      summary: `Emailed the ${stage ? `${stage}-day` : 'end-date'} reminder for ${c.contractNo} (${c.tenant.name}) to ${supers.length + admins.length} people`,
      details: { daysLeft, to: [...supers, ...admins].map((u) => u.email) },
    });
  }
  return { checked: due.length, sent };
}

/** Runs the check now and then every few hours (CONTRACT_ALERT_HOURS, default 6; 0 turns it off). */
export function scheduleContractAlerts() {
  const hours = Number(process.env.CONTRACT_ALERT_HOURS ?? 6);
  if (!hours) return;
  const run = () => runContractAlerts().then(
    (r) => r.sent && console.log(`[contracts] sent ${r.sent} expiry reminder email(s)`),
    (e) => console.error('[contracts] reminder check failed:', e.message),
  );
  setTimeout(run, 5000).unref();
  setInterval(run, hours * 36e5).unref();
}
