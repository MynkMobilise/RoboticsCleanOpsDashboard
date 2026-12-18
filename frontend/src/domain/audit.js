// Audit log vocabulary. Action names match backend/src/routes/* (audit(...) calls).

export const AUDIT_ACTION = {
  LOGIN: 'Signed in', LOGIN_FAILED: 'Sign-in failed', LOGOUT: 'Signed out', INVITE_ACCEPTED: 'Invite accepted', PASSWORD_RESET: 'Password reset by link', PASSWORD_CHANGED: 'Password changed', PROFILE_UPDATED: 'Profile edited',
  TENANT_SIGNED_UP: 'Tenant signed up', TENANT_CREATED: 'Tenant added', TENANT_UPDATED: 'Tenant edited', TENANT_SUSPENDED: 'Tenant suspended',
  TENANT_REACTIVATED: 'Tenant reactivated', TENANT_DELETED: 'Tenant deleted',
  USER_ADDED: 'User added', USER_UPDATED: 'User edited', USER_ROLE_CHANGED: 'Role changed', USER_PASSWORD_SET: 'Password set by admin',
  USER_ACTIVATED: 'User activated', USER_DEACTIVATED: 'User deactivated', USER_LINK_SENT: 'Sign-in link emailed', USER_DELETED: 'User removed', SUPER_ADMIN_ADDED: 'Super admin added', SUPER_ADMIN_REMOVED: 'Super admin removed',
  ROBOT_ADDED: 'Robot added', ROBOTS_ADDED: 'Robots added', ROBOT_UPDATED: 'Robot edited', ROBOT_RENAMED: 'Robot renamed', UPKEEP_RECORDED: 'Upkeep recorded', ROBOT_STATUS_CHANGED: 'Robot status changed',
  ROBOTS_ASSIGNED: 'Robots given to tenant', ROBOTS_UNASSIGNED: 'Robots back to stock', ROBOT_DELETED: 'Robot deleted',
  SITE_ADDED: 'Site added', SITE_UPDATED: 'Site edited', SITE_DELETED: 'Site deleted', ROBOTS_MAPPED: 'Robots mapped to site', ROBOTS_UNMAPPED: 'Robots removed from site',
  CONTRACT_ADDED: 'Contract added', CONTRACT_UPDATED: 'Contract edited', CONTRACT_DELETED: 'Contract deleted', CONTRACT_REMINDER_SENT: 'Expiry reminder emailed',
};
export const AUDIT_ENTITY = { TENANT: 'Tenants', USER: 'Users & sign-in', ROBOT: 'Robots', SITE: 'Sites', CONTRACT: 'Contracts' };
/** Colour group for the action chip. */
export const actionTone = (a) => (/DELETED|REMOVED|FAILED|SUSPENDED|DEACTIVATED/.test(a) ? 'bad' : /ADDED|CREATED|SIGNED_UP|ACCEPTED|REACTIVATED|ACTIVATED/.test(a) ? 'ok' : /LOGIN|LOGOUT/.test(a) ? 'muted' : 'info');
