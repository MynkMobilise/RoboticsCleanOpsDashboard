// Errors the API returns as { message } with a status code, and the Express error handler.

import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const badRequest = (m, extra) => new HttpError(400, m, extra);
export const unauthorized = (m = 'Please sign in.') => new HttpError(401, m);
export const forbidden = (m = 'You do not have access to this.') => new HttpError(403, m);
export const notFound = (m = 'Not found.') => new HttpError(404, m);
export const conflict = (m, extra) => new HttpError(409, m, extra);

/** Reads a positive integer route parameter such as :tenantId. */
export function intParam(v, name = 'id') {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw notFound(`Unknown ${name}.`);
  return n;
}

// [text in the unique index name, form field, message]
const UNIQUE = [
  ['email', 'email', 'A user with this email already exists.'],
  ['serial', 'serialNo', 'A robot with this serial number is already in the robot master.'],
  ['keenon', 'keenonDeviceId', 'Another robot already has this Keenon device ID.'],
  ['contract_no', 'contractNo', 'A contract with this number already exists.'],
  ['code', 'code', 'This workspace ID is already taken.'],
];

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof ZodError) {
    const fields = {};
    for (const i of err.issues) fields[i.path.join('.')] ??= i.message;
    const [first] = err.issues;
    return res.status(400).json({ message: first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request.', fields });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const target = String(err.meta?.target || '').toLowerCase();
    const hit = UNIQUE.find(([k]) => target.includes(k));
    return res.status(409).json({ message: hit?.[2] || 'This record already exists.', fields: hit ? { [hit[1]]: hit[2] } : undefined });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ message: err.message, ...(err.extra || {}) });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ message: 'Request body is not valid JSON.' });
  console.error(err);
  return res.status(500).json({ message: 'Something went wrong on the server.' });
}
