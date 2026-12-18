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
| `contracts` | `id` INT, `tenant_id` INT → tenants, `type` AMC/CMC, `contract_no` (unique), provider, `start_date`, `end_date`, `pm_visits`, `pm_visits_done`, `value`, scope, notes, `alerted_at_days` (last reminder sent), `created_by_id` INT → users |
| `audit_logs` | `id` INT, `actor_id` INT → users (+ name/role copies), `tenant_id` INT → tenants, `action`, `entity_type`, `entity_id`, `entity_label`, `summary`, `details` JSON, `ip`, `created_at`: who did what, and when |
| `contract_robots` | `id` INT, `contract_id` INT → contracts, `robot_id` INT → robots (unique pair): robots a contract covers |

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

Then start the frontend with `npm run dev:api` in `frontend/` (it proxies `/api` to port 4000; fleet data stays on sample data until the Keenon endpoints exist) and sign in at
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
If the SMTP server does not answer, sending gives up after `SMTP_TIMEOUT_MS` (default 10000) instead of hanging the page, and the email is marked `FAILED`.
Super admins see the email status on the Overview page ("Email sending": Check again, Send me a test email), and a warning bar across the console when email is not set up or failing (`GET /api/admin/mail`, `POST /api/admin/mail/check`, `POST /api/admin/mail/test`).
To resend an invite: open the tenant, then the user's More menu, then Resend invite.

**Contract expiry reminders.** The server checks AMC/CMC end dates at startup and then every `CONTRACT_ALERT_HOURS` (default 6; `0` turns it off).
Each contract gets one reminder 60, 30 and 7 days before its end date and one on the day it ends, sent to every active super admin and to the tenant's active admins.
Changing a contract's end date re-arms the reminders. If several API servers run, only one sends each reminder.

## Tests

`ALLOW_TEST_DB_WIPE=1 npm test` runs the API tests in `test/` against the database in `DB_NAME`.
**They wipe the `users` and `tenants` tables**, so use a throwaway database (without the flag they refuse to run).

## Robot telemetry

Live status, tasks, faults, daily totals and floor maps live in their own tables (`site_maps`, `robot_states`,
`cleaning_tasks`, `robot_faults`, `robot_daily_stats`, `robot_events`). Only `src/telemetry/store.js` writes them.
A telemetry source feeds the store every `TELEMETRY_TICK_SECONDS`:

- `TELEMETRY_SOURCE=simulator` (default): `src/telemetry/simulator.js` gives every robot at an active site 30 days of
  history and then runs it through a realistic day (tasks, charging, faults, going offline). Robots moved between sites
  are re-docked; robots in MAINTENANCE show as offline.
- `TELEMETRY_SOURCE=keenon`: the Keenon cloud API, see below.
- `TELEMETRY_SOURCE=off`: nothing is written.

Days follow `TELEMETRY_TZ` (default `Asia/Kolkata`).

### Connecting Keenon

1. In the robot master (super admin > Robots), fill in each robot's **Keenon device ID**. Only robots with an ID are polled.
2. In `backend/.env` set `KEENON_API_BASE` and `KEENON_APP_ID` + `KEENON_APP_SECRET` (or `KEENON_ACCESS_TOKEN`).
3. Run `npm run keenon:check`. It signs in, reads every linked robot and prints the raw rows next to what the dashboard
   makes of them. It writes nothing.
4. If a field or path is named differently, change `KEENON_*_PATH` in `.env`, or the name lists in
   `src/telemetry/keenon/mapping.js`. Pin state values with `KEENON_STATE_MAP` (e.g. `{"mainState:3":"cleaning"}`) and
   task statuses with `KEENON_TASK_STATUS_MAP`.
5. Set `TELEMETRY_SOURCE=keenon` and restart. Robots without a device ID show "awaiting data"
   (or keep simulating with `KEENON_SIMULATE_UNLINKED=1`).

How it works (`src/telemetry/keenon/`): `client.js` gets and caches a token and calls the API; `mapping.js` turns rows
into our fields (status: cleaning, transit, idle, charging, fault, offline); `source.js` polls status for all linked
robots every tick, opens and closes faults from the error code, wears parts while cleaning, and syncs task history every
`KEENON_TASK_SECONDS` (30 days on the first sync) into tasks and daily totals. A robot Keenon stops reporting goes
offline after `KEENON_OFFLINE_AFTER_SECONDS`. Keenon floor maps are not read yet: robots sit on placeholder site maps,
with positions placed by `KEENON_POS_*`. The dashboard stays read-only: no commands are sent to robots.
