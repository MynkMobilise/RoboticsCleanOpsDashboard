// /api/admin/mail: is email sending set up and working? Lets super admins check it and send themselves a test.

import { Router } from 'express';
import { prisma } from '../db.js';
import { requireRole, requireUser } from '../auth.js';
import { mailStatus, sendMail, verifyMailer } from '../lib/mailer.js';

export const adminMailRouter = Router();
adminMailRouter.use(requireUser, requireRole('SUPER_ADMIN'));

async function status() {
  const since = new Date(Date.now() - 24 * 36e5);
  const [failed, lastFailed] = await Promise.all([
    prisma.emailLog.count({ where: { status: 'FAILED', createdAt: { gte: since } } }),
    prisma.emailLog.findFirst({ where: { status: 'FAILED' }, orderBy: { id: 'desc' }, select: { toEmail: true, error: true, createdAt: true } }),
  ]);
  return { ...mailStatus(), failedLast24h: failed, lastFailed };
}

adminMailRouter.get('/', async (req, res) => res.json(await status()));

/** Checks the SMTP login again (after fixing .env and restarting, or a provider outage). */
adminMailRouter.post('/check', async (req, res) => { await verifyMailer(); res.json(await status()); });

/** Sends a test email to the signed-in super admin. */
adminMailRouter.post('/test', async (req, res) => {
  const r = await sendMail({
    to: req.user.email, subject: 'Robot Fleet Command test email', template: 'test', userId: req.user.id,
    text: 'This is a test email from Robot Fleet Command. Email sending works.',
    html: '<p>This is a test email from Robot Fleet Command. Email sending works.</p>',
  });
  res.json({ to: req.user.email, ...r, mail: await status() });
});
