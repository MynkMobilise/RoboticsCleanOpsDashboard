// Settings from the environment (see .env.example).

const isProd = process.env.NODE_ENV === 'production';

export const config = {
  port: Number(process.env.PORT || 4000),
  isProd,
  sessionDays: Number(process.env.SESSION_DAYS || 7),
  corsOrigin: process.env.CORS_ORIGIN || '',
  cookieName: 'cleanops_session',
  /** Public URL of the frontend, used in emailed links. */
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  inviteHours: Number(process.env.INVITE_HOURS || 72),
  resetMinutes: Number(process.env.RESET_MINUTES || 60),
  /** Single sign-on through an OpenID Connect provider (the existing application, Azure AD, Google, Keycloak, ...). On when SSO_ISSUER is set. */
  sso: {
    issuer: (process.env.SSO_ISSUER || '').trim(),
    clientId: process.env.SSO_CLIENT_ID || '',
    clientSecret: process.env.SSO_CLIENT_SECRET || '',
    scope: process.env.SSO_SCOPE || 'openid email profile',
    /** Text on the button, e.g. "Sign in with Mobilise One". */
    label: process.env.SSO_LABEL || 'Sign in with SSO',
    /** Defaults to <APP_URL>/api/auth/sso/callback. Register this exact URL with the provider. */
    redirectUri: process.env.SSO_REDIRECT_URI || '',
    /** Claim that holds the user's email. */
    emailClaim: process.env.SSO_EMAIL_CLAIM || 'email',
    /** Refuse emails the provider marks email_verified=false. */
    requireVerifiedEmail: process.env.SSO_REQUIRE_VERIFIED_EMAIL !== 'false',
    /** Comma-separated email domains allowed to use SSO; empty = any. */
    allowedDomains: (process.env.SSO_ALLOWED_DOMAINS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean),
    /** Hide the email + password form and only offer SSO. */
    only: process.env.SSO_ONLY === 'true',
    /** Allow a plain-http issuer (local testing only). */
    allowHttp: process.env.SSO_ALLOW_HTTP === 'true',
  },
  mail: {
    /** smtp when SMTP_HOST is set, otherwise log (emails are printed, not sent). */
    transport: process.env.MAIL_TRANSPORT || (process.env.SMTP_HOST ? 'smtp' : 'log'),
    from: process.env.MAIL_FROM || 'Robot Fleet Command <no-reply@localhost>',
    smtp: {
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      // Fail in seconds, not minutes, when the host is wrong or the port is blocked (nodemailer waits 2-10 min by default),
      // so a page that sends an email never hangs.
      connectionTimeout: Number(process.env.SMTP_TIMEOUT_MS || 10000),
      greetingTimeout: Number(process.env.SMTP_TIMEOUT_MS || 10000),
      socketTimeout: Number(process.env.SMTP_TIMEOUT_MS || 10000) * 2,
    },
  },
};
