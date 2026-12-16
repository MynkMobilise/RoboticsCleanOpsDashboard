// Sends email through SMTP (any provider: Microsoft 365, Google Workspace, Zoho, SES, SendGrid...)
// or, with no SMTP configured, prints it to the server log. Every attempt is written to email_logs.
// Sending never throws: callers get { status, error } and decide what to tell the user.

import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { prisma } from '../db.js';

let transporter;
function transport() {
  if (config.mail.transport !== 'smtp') return null;
  transporter ??= nodemailer.createTransport(config.mail.smtp);
  return transporter;
}

/** Emails "sent" in log mode, newest last. Tests read this. */
export const outbox = [];

export async function sendMail({ to, subject, html, text, template, userId = null, tenantId = null }) {
  let status = 'SENT', error = null;
  const t = transport();
  try {
    if (t) {
      await t.sendMail({ from: config.mail.from, to, subject, html, text });
    } else {
      status = 'LOGGED';
      outbox.push({ to, subject, text, template });
      if (outbox.length > 50) outbox.shift();
      if (process.env.NODE_ENV !== 'test') console.log(`\n[mail:log] To: ${to}\nSubject: ${subject}\n\n${text}\n`);
    }
  } catch (e) {
    status = 'FAILED';
    error = String(e.message || e).slice(0, 500);
    console.error('[mail] send failed:', error);
  }
  if (status === 'SENT') lastCheck = { ok: true, error: null, at: new Date() };
  if (status === 'FAILED') lastCheck = { ok: false, error, at: new Date() };
  await prisma.emailLog.create({ data: { toEmail: to, subject, template, status, error, userId, tenantId } }).catch((e) => console.error('[mail] log failed:', e.message));
  return { status, error };
}

/** Checks the SMTP login at startup so a wrong password shows up in the log right away. */
/** Result of the last SMTP check, shown to super admins so a broken setup is visible in the console. */
let lastCheck = { ok: null, error: null, at: null };

export async function verifyMailer() {
  const t = transport();
  if (!t) { lastCheck = { ok: false, error: null, at: new Date() }; return console.log('[mail] No SMTP_HOST set: emails are printed to this log, not sent.'); }
  try {
    await t.verify();
    lastCheck = { ok: true, error: null, at: new Date() };
    console.log(`[mail] SMTP ready (${config.mail.smtp.host}).`);
  } catch (e) {
    lastCheck = { ok: false, error: String(e.message || e).slice(0, 300), at: new Date() };
    console.error('[mail] SMTP check failed:', e.message);
  }
}

/** { mode: 'smtp' | 'log', host, port, from, ok, error, checkedAt }. No passwords. */
export function mailStatus() {
  const smtp = config.mail.transport === 'smtp';
  return { mode: smtp ? 'smtp' : 'log', host: smtp ? config.mail.smtp.host : null, port: smtp ? config.mail.smtp.port : null,
    from: config.mail.from, ok: lastCheck.ok, error: lastCheck.error, checkedAt: lastCheck.at };
}
