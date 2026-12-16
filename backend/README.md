# Backend

Node.js (20.6+) + Express 5 API with MySQL and Prisma 6 (schema + migrations).

Built so far: sign-in (session cookie), tenant self-signup, and the super admin APIs for tenants and their users
(see [../docs/api-contract.md](../docs/api-contract.md)). Fleet data from the Keenon API is still to come.

## Data model (`prisma/schema.prisma`)

| Table | Key columns |
|---|---|
| `tenants` | `id` INT AUTO_INCREMENT, `name`, `code` (workspace ID, unique), contact fields, `fleet_size`, `status` ACTIVE/SUSPENDED, `created_by_id` INT → users |
| `users` | `id` INT AUTO_INCREMENT, `tenant_id` INT → tenants (NULL for super admins), `email` (unique across tenants), `password_hash` (bcrypt), `role` SUPER_ADMIN/TENANT_ADMIN/TENANT_USER, `status` ACTIVE/INACTIVE, `last_login_at` |

All primary keys are auto-increment integers and all foreign keys are integers. No UUIDs.

## Run it

```bash
cd backend
npm install
cp .env.example .env          # set DATABASE_URL, JWT_SECRET and the SUPERADMIN_* values
npm run db:migrate            # creates the tables (prisma migrate dev); use db:deploy on servers
npm run db:seed               # creates the first super admin from SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD
npm run dev                   # http://localhost:4000
```

Then start the frontend with `VITE_API_MODE=http npm run dev` (it proxies `/api` to port 4000) and sign in at
`http://localhost:5173/admin/login`.

## Tests

`ALLOW_TEST_DB_WIPE=1 npm test` runs the API tests in `test/` against the database in `DATABASE_URL`.
**They wipe the `users` and `tenants` tables**, so use a throwaway database (without the flag they refuse to run).
