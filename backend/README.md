# Backend

Node.js (20.6+) + Express 5 API with MySQL and Prisma 6 (schema + migrations).

Built so far: sign-in (session cookie), tenant self-signup, super admin APIs for tenants and their users, invite and password emails, the robot master, and tenant sites with robot-to-site mapping
(see [../docs/api-contract.md](../docs/api-contract.md)). Fleet data from the Keenon API is still to come.

## Data model (`prisma/schema.prisma`)

| Table | Key columns |
|---|---|
| `tenants` | `id` INT AUTO_INCREMENT, `name`, `code` (workspace ID, unique), contact fields, `fleet_size`, `status` ACTIVE/SUSPENDED, `created_by_id` INT → users |
| `users` | `id` INT AUTO_INCREMENT, `tenant_id` INT → tenants (NULL for super admins), `email` (unique across tenants), `password_hash` (bcrypt), `role` SUPER_ADMIN/TENANT_ADMIN/TENANT_USER, `status` ACTIVE/INACTIVE, `last_login_at` |

| `user_sessions` | `id` INT, `user_id` INT → users, `token_hash` (SHA-256 of the cookie token), `expires_at`, `revoked_at`, `last_seen_at`, `ip`, `user_agent` |
| `user_tokens` | `id` INT, `user_id` INT → users, `purpose` INVITE/RESET, `token_hash` (SHA-256, the raw token is only in the email), `expires_at`, `used_at` |
| `email_logs` | `id` INT, `user_id` INT → users, `tenant_id` INT → tenants, `to_email`, `template`, `subject`, `status` SENT/FAILED/LOGGED, `error` |

| `sites` | `id` INT, `tenant_id` INT → tenants, `name` (unique per tenant), address, city, floors, contact, `status` |
| `robots` | `id` INT, `serial_no` (unique), manufacturer, model, `keenon_device_id` (unique, for the Keenon API later), purchase/warranty dates, `status` ACTIVE/MAINTENANCE/RETIRED, `tenant_id` INT → tenants, `site_id` INT → sites, `assigned_at` |
| `robot_assignments` | `id` INT, `robot_id` INT → robots, `action`, `tenant_id` INT, `site_id` INT, `by_user_id` INT → users: history of every assignment |

All primary keys are auto-increment integers and all foreign keys are integers. No UUIDs.

## Run it

```bash
cd backend
npm install
cp .env.example .env          # set DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME and the SUPERADMIN_* values
npm run db:migrate            # creates the tables (prisma migrate dev); use db:deploy on servers
npm run db:seed               # creates the first super admin from SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD
npm run dev                   # http://localhost:4000
```

Then start the frontend with `npm run dev:api` in `frontend/` (fleet data stays on sample data until the Keenon endpoints exist) (it proxies `/api` to port 4000) and sign in at
`http://localhost:5173/admin/login`.

## Database settings

The connection is set with separate keys in `.env` (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`); there is no `DATABASE_URL`.
`src/db.js` builds the connection from them at startup, and the `db:*` npm scripts run Prisma through `scripts/prisma.js`, which does the same.
Run Prisma commands through `npm run prisma -- <command>` (for example `npm run prisma -- migrate status`) rather than `npx prisma`.

## Email

Invites, password reset links, welcome and "password changed" emails go out through SMTP, so any provider works:
Microsoft 365 (`smtp.office365.com:587`), Google Workspace (`smtp.gmail.com:587` with an app password), Zoho, Amazon SES SMTP or SendGrid SMTP.
Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` and `APP_URL` (the frontend's public URL, used in links) in `.env`.
With no `SMTP_HOST`, emails are printed to the server log instead and marked `LOGGED`; the super admin console then shows the link to share by hand.
The server checks the SMTP login at startup and logs the result. Every email is recorded in `email_logs`.

## Tests

`ALLOW_TEST_DB_WIPE=1 npm test` runs the API tests in `test/` against the database in `DB_NAME`.
**They wipe the `users` and `tenants` tables**, so use a throwaway database (without the flag they refuse to run).
