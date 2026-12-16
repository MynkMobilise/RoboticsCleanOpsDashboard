// Shared tenant/user vocabulary. Values match the backend enums (backend/prisma/schema.prisma).

export const FLEET_SIZES = [['1-5', '1–5 robots'], ['6-20', '6–20 robots'], ['21-50', '21–50 robots'], ['50+', '50+ robots']];
export const fleetLabel = (v) => FLEET_SIZES.find(([k]) => k === v)?.[1] || '—';

export const ROLE_LABEL = { SUPER_ADMIN: 'Super admin', TENANT_ADMIN: 'Tenant admin', TENANT_USER: 'User' };
export const TENANT_STATUS = { ACTIVE: 'Active', SUSPENDED: 'Suspended' };
export const USER_STATUS = { ACTIVE: 'Active', INACTIVE: 'Inactive' };

export const CODE_RE = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/;
export const PHONE_RE = /^[+0-9 ()-]{7,20}$/;

export const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/, '');

export const ROBOT_STATUS = { ACTIVE: 'Active', MAINTENANCE: 'Maintenance', RETIRED: 'Retired' };
export const ROBOT_ACTION = { ASSIGNED_TENANT: 'Given to', UNASSIGNED_TENANT: 'Taken back from', MAPPED_SITE: 'Mapped to site', UNMAPPED_SITE: 'Removed from site' };
