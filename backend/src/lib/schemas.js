// Request body validation (zod). Empty strings from forms become undefined/null.

import { z } from 'zod';

const blank = (v) => (v === null || (typeof v === 'string' && v.trim() === '') ? undefined : v);
const str = (max) => z.string().trim().max(max);
const opt = (max) => z.preprocess(blank, str(max).optional());
/** Optional on create; on update an empty string clears the value (null). */
const nullable = (max) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), str(max).nullable().optional());

export const email = z.string().trim().toLowerCase().max(191).email('Enter a valid email address.');
export const password = z.string().min(8, 'Use at least 8 characters.').max(72, 'Use at most 72 characters.');
const phone = z.preprocess(blank, z.string().trim().regex(/^[+0-9 ()-]{7,20}$/, 'Enter a valid phone number.').optional());
const phoneNullable = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z.string().trim().regex(/^[+0-9 ()-]{7,20}$/, 'Enter a valid phone number.').nullable().optional());
export const code = z.string().trim().toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{1,30})[a-z0-9]$/, 'Use 3–32 lowercase letters, digits or dashes.');
const name = (max) => str(max).min(2, 'Enter at least 2 characters.');

export const FLEET_SIZES = ['1-5', '6-20', '21-50', '50+'];
const fleetSize = z.preprocess(blank, z.enum(FLEET_SIZES).optional());

export const loginBody = z.object({ email, password: z.string().min(1, 'Enter your password.') });

const personBody = z.object({ name: name(120), email, phone, password: z.preprocess(blank, password.optional()) });
/** Either email an invite link (user sets their own password) or give a temporary password, or both. */
const needsAccess = (b) => b.sendInvite || !!b.password;
const ACCESS_MSG = { message: 'Set a temporary password or send an invite email.', path: ['password'] };

export const tenantCreateBody = z.object({
  name: name(150),
  code: z.preprocess(blank, code.optional()),
  contactEmail: z.preprocess(blank, email.optional()),
  contactPhone: phone,
  address: opt(255),
  city: opt(100),
  fleetSize,
  /** The first user of the tenant, created as its tenant admin. */
  admin: personBody.extend({ sendInvite: z.boolean().default(true) }).refine(needsAccess, ACCESS_MSG),
});

export const tenantUpdateBody = z.object({
  name: name(150).optional(),
  code: code.optional(),
  contactEmail: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), email.nullable().optional()),
  contactPhone: phoneNullable,
  address: nullable(255),
  city: nullable(100),
  fleetSize: z.preprocess((v) => (v === '' ? null : v), z.enum(FLEET_SIZES).nullable().optional()),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
});

export const tenantRole = z.enum(['TENANT_ADMIN', 'TENANT_USER']);

export const userCreateBody = personBody.extend({ role: tenantRole.default('TENANT_USER'), sendInvite: z.boolean().default(true) }).refine(needsAccess, ACCESS_MSG);

export const forgotBody = z.object({ email });
export const tokenBody = z.object({ token: z.string().min(10).max(100) });
export const setPasswordBody = tokenBody.extend({ password });

export const userUpdateBody = z.object({
  name: name(120).optional(),
  email: email.optional(),
  phone: phoneNullable,
  role: tenantRole.optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  password: password.optional(),
});

/** Self-service signup from the public /signup page. */
export const signupBody = z.object({
  orgName: name(150),
  workspace: code,
  fleetSize,
  name: name(120),
  email,
  phone,
  password,
});

/** ?page=1&pageSize=25 (pageSize up to 100). */
export const paging = {
  page: z.preprocess(blank, z.coerce.number().int().min(1).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
};

export const listQuery = z.object({
  q: z.preprocess(blank, str(100).optional()),
  status: z.preprocess(blank, z.enum(['ACTIVE', 'SUSPENDED']).optional()),
  ...paging,
});

export const deleteTenantBody = z.object({ confirmCode: z.string().trim().toLowerCase() });

// ---- robot master and sites ----------------------------------------------
const nul = (v) => (typeof v === 'string' && v.trim() === '' ? null : v);
const date = z.preprocess((v) => (v === '' ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.').nullable().optional());
const serialNo = z.string().trim().toUpperCase().min(3, 'Enter the serial number.').max(64).regex(/^[A-Z0-9._/:#-]+$/, 'Use letters, digits and . - _ / : #.');
const id = z.coerce.number().int().positive();

const robotFields = {
  name: z.preprocess(nul, str(120).nullable().optional()),
  manufacturer: z.preprocess(blank, str(60).optional()),
  model: z.preprocess(blank, str(60).optional()),
  keenonDeviceId: z.preprocess(nul, str(64).nullable().optional()),
  purchaseDate: date,
  warrantyUntil: date,
  notes: z.preprocess(nul, str(500).nullable().optional()),
};

export const robotCreateBody = z.object({ serialNo, ...robotFields, tenantId: z.preprocess(nul, id.nullable().optional()) });

/** Several robots at once: one serial number per entry, shared model and optional tenant. */
export const robotBulkBody = z.object({
  serialNos: z.array(serialNo).min(1, 'Enter at least one serial number.').max(200),
  manufacturer: robotFields.manufacturer, model: robotFields.model, purchaseDate: date, warrantyUntil: date,
  tenantId: z.preprocess(nul, id.nullable().optional()),
});

export const robotUpdateBody = z.object({ serialNo: serialNo.optional(), ...robotFields, status: z.enum(['ACTIVE', 'MAINTENANCE', 'RETIRED']).optional() });

export const robotAssignBody = z.object({ robotIds: z.array(id).min(1).max(500), tenantId: id.nullable() });

export const robotListQuery = z.object({
  q: z.preprocess(blank, str(100).optional()),
  status: z.preprocess(blank, z.enum(['ACTIVE', 'MAINTENANCE', 'RETIRED']).optional()),
  /** a tenant id, or "none" for robots not given to any tenant */
  tenant: z.preprocess(blank, z.union([z.literal('none'), id]).optional()),
  ...paging,
});

export const siteBody = z.object({
  name: name(120),
  code: z.preprocess(nul, str(32).nullable().optional()),
  address: z.preprocess(nul, str(255).nullable().optional()),
  city: z.preprocess(nul, str(100).nullable().optional()),
  floors: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().min(1).max(200).nullable().optional()),
  contactName: z.preprocess(nul, str(120).nullable().optional()),
  contactPhone: phoneNullable,
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});
export const siteUpdateBody = siteBody.partial();

export const robotMapBody = z.object({ robotIds: z.array(id).min(1).max(500), siteId: id.nullable() });

// ---- AMC/CMC contracts ------------------------------------------------------
export const CONTRACT_STATES = ['ACTIVE', 'EXPIRING', 'EXPIRED', 'UPCOMING'];
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
const contractFields = {
  type: z.enum(['AMC', 'CMC']),
  contractNo: z.string().trim().toUpperCase().min(3, 'Enter the contract number.').max(64).regex(/^[A-Z0-9._/:#-]+$/, 'Use letters, digits and . - _ / : #.'),
  provider: z.preprocess(nul, str(150).nullable().optional()),
  startDate: day,
  endDate: day,
  pmVisits: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().int().min(0).max(52).optional()),
  pmVisitsDone: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().int().min(0).max(52).optional()),
  value: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().min(0).max(9999999999).nullable().optional()),
  scope: z.preprocess(nul, str(1000).nullable().optional()),
  notes: z.preprocess(nul, str(500).nullable().optional()),
  robotIds: z.array(id).max(500).optional(),
};
const datesInOrder = (b) => !b.startDate || !b.endDate || b.endDate > b.startDate;
const ORDER_MSG = { message: 'The end date must be after the start date.', path: ['endDate'] };
const visitsInRange = (b) => b.pmVisits == null || b.pmVisitsDone == null || b.pmVisitsDone <= b.pmVisits;
const VISITS_MSG = { message: 'Cannot be more than the visits in the contract.', path: ['pmVisitsDone'] };
export const contractCreateBody = z.object({ tenantId: id, ...contractFields }).refine(datesInOrder, ORDER_MSG).refine(visitsInRange, VISITS_MSG);
export const contractUpdateBody = z.object(contractFields).partial().refine(datesInOrder, ORDER_MSG).refine(visitsInRange, VISITS_MSG);
export const contractListQuery = z.object({
  q: z.preprocess(blank, str(100).optional()),
  tenant: z.preprocess(blank, id.optional()),
  type: z.preprocess(blank, z.enum(['AMC', 'CMC']).optional()),
  state: z.preprocess(blank, z.enum(CONTRACT_STATES).optional()),
  ...paging,
});

// ---- audit log -----------------------------------------------------------
export const AUDIT_ENTITIES = ['TENANT', 'USER', 'ROBOT', 'SITE', 'CONTRACT'];
export const auditListQuery = z.object({
  q: z.preprocess(blank, str(100).optional()),
  tenant: z.preprocess(blank, z.union([z.literal('platform'), id]).optional()),
  entity: z.preprocess(blank, z.enum(AUDIT_ENTITIES).optional()),
  action: z.preprocess(blank, z.string().trim().regex(/^[A-Z_]{3,40}$/).optional()),
  /** Leave out sign-ins and sign-outs (on by default: they are most of the rows). */
  hideLogins: z.preprocess((v) => (v === undefined || v === '' ? true : v === 'true' || v === '1' || v === true), z.boolean()),
  from: z.preprocess(blank, day.optional()),
  to: z.preprocess(blank, day.optional()),
  ...paging,
});

// ---- super admin users ---------------------------------------------------
export const superAdminCreateBody = personBody.extend({ sendInvite: z.boolean().default(true) }).refine(needsAccess, ACCESS_MSG);
export const superAdminUpdateBody = z.object({
  name: name(120).optional(),
  email: email.optional(),
  phone: phoneNullable,
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  password: password.optional(),
});

/** Tenant admin adding someone to their own organisation (same choices as the super admin). */
export const teamCreateBody = userCreateBody;
export const teamUpdateBody = userUpdateBody;

/** Anyone editing their own profile. Email and role are changed by an admin. */
export const profileBody = z.object({ name: name(120).optional(), phone: phoneNullable });
export const changePasswordBody = z.object({ currentPassword: z.string().min(1, 'Enter your current password.'), newPassword: password })
  .refine((b) => b.currentPassword !== b.newPassword, { message: 'Choose a password different from your current one.', path: ['newPassword'] });

/** Tenant admin's friendly name for one of their robots; empty clears it. */
export const robotNameBody = z.object({ name: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(120).nullable()) });

export const upkeepBody = z.object({
  component: z.string().trim().min(1).max(16),
  action: z.enum(['CLEANED', 'REPLACED', 'EMPTIED', 'REFILLED']),
  note: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(255).nullable().optional()),
});
