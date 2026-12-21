# Robotics CleanOps Dashboard

Fleet operations dashboard for Keenon KLEENBOT C40 cleaning robots across several sites.

| Folder | What it is | Status |
| --- | --- | --- |
| `frontend/` | React 18 + Vite web app (all 17 screens from the prototype) | Built, runs on sample data |
| `backend/` | Node.js + Express API, MySQL via Prisma | Auth + super admin tenants/users built; fleet APIs planned |
| `docs/` | API contract between the two | Draft |

## Run the frontend

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in frontend/dist
```

By default the app runs in **mock mode**: sample data is generated in the browser and a
simulated live feed moves robots every 2 seconds. No backend is needed.

To point it at the Express backend later, copy `frontend/.env.example` to `frontend/.env` and set
`VITE_API_MODE=http`. The dev server proxies `/api` to `VITE_API_PROXY` (default `http://localhost:4000`).
The endpoints the frontend expects are in [docs/api-contract.md](docs/api-contract.md).

## Run the backend

See [backend/README.md](backend/README.md): MySQL, `npm run db:migrate`, `npm run db:seed` (creates the first super admin), `npm run dev`.
Then run the frontend against it with `cd frontend && npm run dev:api` (uses `frontend/.env.api`) and sign in at
http://localhost:5173/admin/login with the `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` from `backend/.env`.
Fleet screens stay on sample data in this mode until the backend has `/api/fleet`.

## Super admin console

`/admin/tenants` (super admins only): list tenants, add a tenant together with its tenant admin,
and manage each tenant's users (invite by email, make admin, deactivate, reset password, suspend tenant).
`/admin/robots` is the robot master: add robots by serial number (one or many) and give them to tenants.
Tenant admins then add their sites and map robots to sites under **Setup → Sites & robots** (`/my-sites`).
In mock mode it runs on a browser store seeded with one demo tenant, 2 sites and 8 robots; sign in at `/admin/login` with any email,
or at `/login` as `manager@demo.test` (demo tenant admin) with any 8+ character password.

## Single sign-on (OpenID Connect)

Users can sign in with an existing application or company identity provider (Azure AD / Entra ID, Google, Keycloak, Okta, Auth0,
or your own app if it is an OpenID Connect provider). Email + password login keeps working alongside it.

1. In the provider, register a web client. Redirect URI: `<APP_URL>/api/auth/sso/callback` (for local dev `http://localhost:5173/api/auth/sso/callback`). Scopes: `openid email profile`.
2. In `backend/.env` set `SSO_ISSUER` (the provider's issuer URL, the one that serves `/.well-known/openid-configuration`), `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET` and the button text `SSO_LABEL`. Other options are in `backend/.env.example`.
3. Restart the backend. The login pages show a "Sign in with ..." button.

Only people who already have an account (created or invited by an admin) can sign in. The first SSO sign-in matches them by email
and links the provider's account id to the user (`users.sso_subject`), so later sign-ins still work if the email changes at the provider.
An invited user who has not set a password yet can sign in with SSO straight away. Super admins use the SSO button on `/admin/login`.
Deactivated users, suspended tenants, unknown or unverified emails are refused with a message on the login page, and every attempt goes to the audit log.

## Scope assumptions

- **View-only.** The dashboard reads robot data and sends no commands (start/stop tasks) to robots.
  This is an open question in the BRD; it was assumed view-only until confirmed.
- Keenon API access, state enumerations, coordinate origin and fault codes are still to be confirmed,
  so the values that depend on them are placeholders (marked `TODO(BRD open question)` in code).
