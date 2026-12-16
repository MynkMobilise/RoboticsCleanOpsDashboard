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
};
