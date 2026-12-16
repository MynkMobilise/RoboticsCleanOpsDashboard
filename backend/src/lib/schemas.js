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

export const listQuery = z.object({
  q: z.preprocess(blank, str(100).optional()),
  status: z.preprocess(blank, z.enum(['ACTIVE', 'SUSPENDED']).optional()),
});
