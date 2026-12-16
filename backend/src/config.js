// Settings from the environment (see .env.example).

const isProd = process.env.NODE_ENV === 'production';

if (isProd && !process.env.JWT_SECRET) throw new Error('JWT_SECRET must be set in production');

export const config = {
  port: Number(process.env.PORT || 4000),
  isProd,
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  sessionDays: Number(process.env.SESSION_DAYS || 7),
  corsOrigin: process.env.CORS_ORIGIN || '',
  cookieName: 'cleanops_session',
  /** Public URL of the frontend, used in emailed links. */
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  inviteHours: Number(process.env.INVITE_HOURS || 72),
  resetMinutes: Number(process.env.RESET_MINUTES || 60),
  mail: {
    /** smtp when SMTP_HOST is set, otherwise log (emails are printed, not sent). */
    transport: process.env.MAIL_TRANSPORT || (process.env.SMTP_HOST ? 'smtp' : 'log'),
    from: process.env.MAIL_FROM || 'Robot Fleet Command <no-reply@localhost>',
    smtp: {
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    },
  },
};
