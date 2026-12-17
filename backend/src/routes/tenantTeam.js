// /api/tenant/team: the tenant admin manages the people in their own organisation.
// Same rules as the super admin console (lib/tenantUsers.js), plus: you cannot demote, deactivate or remove yourself,
// and you change your own password from My profile, not here.

import { Router } from 'express';
import { prisma } from '../db.js';
import { requireRole, requireUser } from '../auth.js';
import { intParam } from '../lib/http.js';
import { teamCreateBody, teamUpdateBody } from '../lib/schemas.js';
import { USER_FIELDS, addTenantUser, removeTenantUser, sendTenantUserLink, updateTenantUser, usersView } from '../lib/tenantUsers.js';

export const tenantTeamRouter = Router();
tenantTeamRouter.use(requireUser, requireRole('TENANT_ADMIN'));

tenantTeamRouter.get('/', async (req, res) => {
  const users = await prisma.user.findMany({ where: { tenantId: req.user.tenantId }, select: USER_FIELDS });
  res.json({ users: usersView(users), meId: req.user.id });
});

tenantTeamRouter.post('/', async (req, res) => {
  res.status(201).json(await addTenantUser(req, req.user.tenant, teamCreateBody.parse(req.body)));
});

tenantTeamRouter.patch('/:userId', async (req, res) => {
  res.json(await updateTenantUser(req, req.user.tenantId, intParam(req.params.userId, 'user'), teamUpdateBody.parse(req.body), { self: req.user.id }));
});

tenantTeamRouter.post('/:userId/email-link', async (req, res) => {
  res.json(await sendTenantUserLink(req, req.user.tenantId, intParam(req.params.userId, 'user')));
});

tenantTeamRouter.delete('/:userId', async (req, res) => {
  res.json(await removeTenantUser(req, req.user.tenantId, intParam(req.params.userId, 'user'), { self: req.user.id }));
});
