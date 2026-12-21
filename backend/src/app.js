import { tenantReportsRouter } from './routes/tenantReports.js';
// Express app (no listen), so tests can mount it.

import { tenantTeamRouter } from './routes/tenantTeam.js';
import cookieParser from 'cookie-parser';
import express from 'express';
import { config } from './config.js';
import { errorHandler, notFound } from './lib/http.js';
import { authRouter } from './routes/auth.js';
import { ssoRouter } from './routes/sso.js';
import { adminTenantsRouter } from './routes/adminTenants.js';
import { adminRobotsRouter } from './routes/adminRobots.js';
import { tenantRouter } from './routes/tenantSetup.js';
import { adminOverviewRouter } from './routes/adminOverview.js';
import { adminContractsRouter } from './routes/adminContracts.js';
import { adminAuditRouter, tenantAuditRouter } from './routes/audit.js';
import { adminUsersRouter } from './routes/adminUsers.js';
import { adminMailRouter } from './routes/adminMail.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // Only needed when the frontend is served from another origin; the Vite dev proxy makes it same-origin.
  if (config.corsOrigin) {
    app.use((req, res, next) => {
      res.set({ 'Access-Control-Allow-Origin': config.corsOrigin, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' });
      if (req.method === 'OPTIONS') {
        res.set({ 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE', 'Access-Control-Allow-Headers': 'Content-Type' });
        return res.sendStatus(204);
      }
      return next();
    });
  }

  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.use('/api/auth/sso', ssoRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/admin/tenants', adminTenantsRouter);
  app.use('/api/admin/robots', adminRobotsRouter);
  app.use('/api/admin/overview', adminOverviewRouter);
  app.use('/api/admin/contracts', adminContractsRouter);
  app.use('/api/admin/audit', adminAuditRouter);
  app.use('/api/admin/users', adminUsersRouter);
  app.use('/api/admin/mail', adminMailRouter);
  app.use('/api/tenant/audit', tenantAuditRouter);
  app.use('/api/tenant/team', tenantTeamRouter);
  app.use('/api/tenant/reports', tenantReportsRouter);
  app.use('/api/tenant', tenantRouter);
  app.use('/api', () => { throw notFound('No such API route.'); });
  app.use(errorHandler);
  return app;
}
