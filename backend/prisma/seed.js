// Creates (or updates the password of) the first super admin from SUPERADMIN_* env vars.
// Usage: npm run db:seed

import { prisma } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

const email = (process.env.SUPERADMIN_EMAIL || '').trim().toLowerCase();
const password = process.env.SUPERADMIN_PASSWORD || '';
const name = process.env.SUPERADMIN_NAME || 'Platform Admin';

if (!email || password.length < 8) {
  console.error('Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD (8+ characters) in backend/.env first.');
  process.exit(1);
}

const passwordHash = await hashPassword(password);
const u = await prisma.user.upsert({
  where: { email },
  update: { passwordHash, role: 'SUPER_ADMIN', tenantId: null, status: 'ACTIVE' },
  create: { email, name, passwordHash, role: 'SUPER_ADMIN' },
});
console.log(`Super admin ready: ${u.email} (id ${u.id})`);
await prisma.$disconnect();
