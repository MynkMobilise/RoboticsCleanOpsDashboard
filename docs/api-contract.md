# Frontend ↔ backend API contract (draft)

The frontend makes two read-only calls. In mock mode (`VITE_API_MODE=mock`) the same JSON is produced
in the browser by `frontend/src/mock/generateFleet.js`, which is the reference implementation of these shapes.
All dates are ISO 8601 strings. Positions are metres on the floor map (60 × 36 grid in the sample).

## `GET /api/fleet`

Full snapshot, loaded once when the app opens.

```jsonc
{
  "generatedAt": "2026-12-14T16:45:00.000Z", // reference "now" for day offsets
  "sample": false,                            // true shows the "Sample data" badge
  "sites":   [{ "id": "GGN", "name": "Gurugram Cyber Park", "buildings": [{ "name": "Tower A" }] }],
  "floors":  [{ "key": "MAP-GGN-1G", "mapId": "MAP-GGN-1G", "site": "GGN", "buildingIndex": 0, "building": "Tower A",
                "floor": "G", "label": "Ground floor", "dock": { "x": 55, "y": 18.5 },
                "zones": [{ "id": "MAP-GGN-1G-A1", "name": "Reception Lobby", "x": 2, "y": 2, "w": 18, "h": 12, "area": 216 }] }],
  "robots":  [{ "id": "KC40S24110021", "name": "C40-GGN-01", "model": "KLEENBOT C40", "site": "GGN",
                "floorKey": "MAP-GGN-1G", "zoneId": "MAP-GGN-1G-A1",
                "status": "cleaning",          // cleaning | transit | idle | charging | fault | offline
                "battery": 65.2, "x": 17.2, "y": 5.2, "progress": 0.18, "slot": 0,
                "taskId": "WO-GGN-1203", "faultId": null, "mode": "Scrub + sweep",
                "cycles": 490, "lowStops": 4, "fw": "v2.4.6", "lastSeen": "…", "doneToday": 3,
                "cleanW": 62, "dirtyW": 30, "dust": 40,   // fresh water %, sewage %, dust bag %
                "comp": { "side": { "cleaned": 2, "used": 120, "installed": 30 }, "fresh": { "cleaned": 1 } },
                "amc": { "type": "AMC", "no": "AMC-GGN-26-102", "start": "…", "end": "…", "provider": "…",
                         "done": 2, "next": "…", "scope": "…" } }],
  "tasks":   [{ "id": "WO-GGN-1203", "rid": "KC40S24110021", "zoneId": "MAP-GGN-1G-A1", "mode": "Vacuum",
                "sched": "…", "dur": 40, "status": "running", "reason": null }], // completed|running|upcoming|stopped|missed
  "faults":  [{ "id": "F-1000", "rid": "…", "day": 0, "code": "E-1021", "type": "Robot stuck / wheel slip",
                "dur": 35, "zoneId": "…", "time": "16:10", "open": true }],     // day = days ago (0 = today)
  "history": { "KC40S24110021": [ /* index = days ago, 30 entries */
                { "sched": 6, "comp": 5, "stop": 1, "miss": 0, "area": 2100, "run": 2.6, "charge": 3.1, "idle": 15,
                  "fault": 0, "off": 0.1, "hrs": 24, "batt": 43, "cycles": 1, "lowStops": 0, "water": 74, "disc": 0 }] },
  "events":  [{ "t": "…", "rid": "…", "msg": "Task completed" }],
  "faultTypes": [["E-1021", "Robot stuck / wheel slip"]]
}
```

## `GET /api/fleet/live`

Polled every 2 seconds while "Live" is on. Returns only what changed since the last poll.

```jsonc
{
  "robots": [{ "id": "…", "status": "cleaning", "battery": 64.9, "x": 17.6, "y": 5.2, "progress": 0.19,
               "zoneId": "…", "taskId": "…", "cleanW": 61.9, "dirtyW": 30.1, "dust": 40, "lastSeen": "…" }],
  "tasks":  [{ "id": "…", "status": "completed", "reason": null }],
  "events": [{ "t": "…", "rid": "…", "msg": "Task completed in Reception Lobby" }]
}
```

## Auth

Login and signup pages call these (see `frontend/src/auth/authApi.js`). In mock mode they run in the browser instead.
Login creates a server-side session (`user_sessions` table) and sets the httpOnly cookie `cleanops_session` with a random token (only its hash is stored).
The frontend stores only the returned profile and confirms it with `GET /api/auth/me` on page load. Any 401 from the API signs the user out in the UI.
`remember: false` gives a browser-session cookie that also ends on the server after 12 hours; otherwise `SESSION_DAYS` (default 7).
Logout ends the session on the server. A password change or deactivation ends all of that user's sessions; suspending a tenant blocks all its users at once.
Errors return a non-2xx status with `{ "message": "…" }`, which the form shows as is.

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/api/auth/tenant/login` | `{ email, password, remember? }` (the backend finds the user's tenant from the email, so emails are unique across tenants) | session |
| POST | `/api/auth/admin/login` | `{ email, password, remember? }` | session |
| POST | `/api/auth/tenant/signup` | `{ orgName, workspace, fleetSize, name, email, phone, password }` | `{ tenant: { id, name } }` |
| POST | `/api/auth/logout` | `{}` | `{}` |
| GET | `/api/auth/me` | | session (401 if signed out) |
| POST | `/api/auth/password/forgot` | `{ email }` | `{ message }`, same answer for unknown emails; emails a 1-hour reset link |
| POST | `/api/auth/password/token` | `{ token }` | `{ purpose: INVITE\|RESET, name, email, tenant, role }` or 400 if invalid/expired/used |
| POST | `/api/auth/password/set` | `{ token, password }` | `{ email, role }`; the link is then used up |

Emailed links open `/set-password?token=…` in the frontend. Invited users have no password until they use their link, so sign-in tells them to use the invite.

Session shape:

```jsonc
{ "role": "tenant" | "superadmin",
  "user": { "id": 12, "name": "Priya Sharma", "email": "priya@acme.com", "role": "TENANT_ADMIN" },
  "tenant": { "id": 3, "name": "Acme Facilities Pvt Ltd", "code": "acme-facilities" } }   // null for superadmin
```

All ids are integers (auto-increment primary keys); there are no UUIDs. `fleetSize` is one of `1-5`, `6-20`, `21-50`, `50+`.

`workspace` (stored as `tenants.code`) is the tenant's unique, URL-safe ID (3–32 chars, lowercase letters, digits, dashes). Signup returns 409 if the workspace ID or the email is already in use.

### Single sign-on (OpenID Connect)

| Method + path | What it does |
|---|---|
| `GET /api/auth/sso/config` | `{ "enabled": true, "label": "Sign in with SSO", "only": false }`, or `{ "enabled": false }` when `SSO_ISSUER` is empty. |
| `GET /api/auth/sso/start?for=tenant\|admin&remember=1\|0&next=/path` | Full-page navigation. Redirects to the provider (code flow with PKCE, state and nonce kept in a 10-minute httpOnly cookie). |
| `GET /api/auth/sso/callback` | The provider returns here. On success sets `cleanops_session` and redirects to `<APP_URL>/sso/complete[?next=/path]`; the page calls `GET /api/auth/me`. On failure redirects to `/login` or `/admin/login` with `?sso_error=<message>`. |

Users are matched by the provider's subject id once linked, otherwise by the email claim (`SSO_EMAIL_CLAIM`). No accounts are created by SSO.

## Super admin: tenants and users

Super admin session required (401 signed out, 403 for tenant users). Implemented in `backend/src/routes/adminTenants.js`;
the frontend calls them from `frontend/src/admin/adminApi.js`.

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/admin/tenants?q=&status=ACTIVE\|SUSPENDED&page=1&pageSize=25` | | `{ tenants: Tenant[], page, pageSize, total, summary: { total, active, suspended, users } }` |
| GET | `/api/admin/tenants/options` | | `{ tenants: [{ id, name, code, status }] }`, all tenants, for dropdowns |
| DELETE | `/api/admin/tenants/:tenantId` | `{ confirmCode }` (the workspace ID) | `{ deleted }`; 409 while it still has robots. Deletes its users and sites |
| POST | `/api/admin/tenants` | `{ name, code?, contactEmail?, contactPhone?, city?, address?, fleetSize?, admin: { name, email, phone?, sendInvite = true, password? } }` | `{ tenant, users, invite }` (201) |
| GET | `/api/admin/tenants/:tenantId` | | `{ tenant, users }` |
| PATCH | `/api/admin/tenants/:tenantId` | any of `name, code, contactEmail, contactPhone, city, address, fleetSize, status` | `{ tenant, users }` |
| GET | `/api/admin/tenants/:tenantId/users` | | `{ users }` |
| POST | `/api/admin/tenants/:tenantId/users` | `{ name, email, phone?, role: TENANT_ADMIN\|TENANT_USER, sendInvite = true, password? }` | `{ user, invite }` (201) |
| PATCH | `/api/admin/tenants/:tenantId/users/:userId` | any of `name, email, phone, role, status: ACTIVE\|INACTIVE, password` | `{ user }` |
| DELETE | `/api/admin/tenants/:tenantId/users/:userId` | | `{ deleted }`; 409 for the last active tenant admin |
| POST | `/api/admin/tenants/:tenantId/users/:userId/email-link` | `{}` | `{ invite }`: invite link if the user has no password yet, else a reset link |
| GET | `/api/admin/tenants/:tenantId/emails` | | `{ emails }`: last 50 emails to this tenant's users |

- New users get in either by an emailed invite link (`sendInvite: true`, the default; they choose their own password) or by a temporary password the super admin shares (`sendInvite: false` + `password`). One of the two is required.
- `invite` is `{ kind: INVITE|RESET, status: SENT|LOGGED|FAILED, error, url }`. `LOGGED` means no SMTP is configured, so the email was only written to the server log; the super admin can copy `url` and share it another way.
- Creating a tenant creates its first user as `TENANT_ADMIN` in the same transaction. If `code` is left out it is made from the name.
- A tenant always keeps at least one active `TENANT_ADMIN`: demoting or deactivating the last one returns 409.
- Suspending a tenant (`status: SUSPENDED`) blocks sign-in and ends existing sessions for all its users.
- Validation errors return 400 with `{ message, fields: { "admin.email": "…" } }`; a duplicate email or workspace ID returns 409.

```jsonc
// Tenant
{ "id": 3, "name": "Acme Facilities Pvt Ltd", "code": "acme-facilities", "contactEmail": "priya@acme.com", "contactPhone": null,
  "address": null, "city": "Pune", "fleetSize": "6-20", "status": "ACTIVE", "createdAt": "…", "updatedAt": "…",
  "createdBy": { "id": 1, "name": "Platform Admin" }, "userCount": 4, "activeUserCount": 3,
  "admins": [{ "id": 12, "name": "Priya Sharma", "email": "priya@acme.com", "status": "ACTIVE" }] }
// User (password hash is never returned)
{ "id": 12, "tenantId": 3, "name": "Priya Sharma", "email": "priya@acme.com", "phone": null, "role": "TENANT_ADMIN",
  "status": "ACTIVE", "hasPassword": false, "lastLoginAt": null, "createdAt": "…", "updatedAt": "…" }   // hasPassword false = invite pending
```

## Robot master (super admin)

Super admin session required. `backend/src/routes/adminRobots.js`, called from `frontend/src/admin/adminApi.js`.

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/admin/robots?q=&status=ACTIVE\|MAINTENANCE\|RETIRED&tenant=<id>\|none&page=1&pageSize=25` | | `{ robots: Robot[], page, pageSize, total, summary: { total, assigned, unassigned, maintenance, retired } }` |
| POST | `/api/admin/robots` | `{ serialNo, name?, manufacturer?, model?, keenonDeviceId?, purchaseDate?, warrantyUntil?, notes?, tenantId? }` | `{ robot }` (201) |
| POST | `/api/admin/robots/bulk` | `{ serialNos: [], manufacturer?, model?, purchaseDate?, warrantyUntil?, tenantId? }` | `{ robots }` (201); all or nothing |
| GET | `/api/admin/robots/:robotId` | | `{ robot, history }` |
| PATCH | `/api/admin/robots/:robotId` | any robot field, `status` | `{ robot }` |
| DELETE | `/api/admin/robots/:robotId` | | `{ deleted }`; only robots in stock (409 otherwise) |
| POST | `/api/admin/robots/assign` | `{ robotIds: [], tenantId: <id> \| null }` | `{ robots, changed }`; null takes robots back to stock |
| GET | `/api/admin/tenants/:tenantId/robots` | | `{ robots, sites }` |

- Serial numbers are stored upper case and are unique. Dates are `YYYY-MM-DD`. Defaults: Keenon, KLEENBOT C40.
- Giving a robot to a tenant (or taking it back) clears its site. Retired robots cannot be given to a tenant.
- Every change is recorded in `robot_assignments` (ASSIGNED_TENANT, UNASSIGNED_TENANT, MAPPED_SITE, UNMAPPED_SITE) with who did it.

## Platform overview (super admin)

`GET /api/admin/overview` (SUPER_ADMIN only) feeds the super admin home page at `/admin/overview`.

```json
{
  "tenants": { "total": 6, "active": 6, "suspended": 0 },
  "robots": { "total": 10, "assigned": 8, "inStock": 2, "unmapped": 5, "maintenance": 1, "retired": 0 },
  "users": { "total": 7, "pendingInvites": 2 },
  "sites": { "total": 2 },
  "perTenant": [{ "id": 109, "name": "Acme Facilities", "code": "acme", "status": "ACTIVE", "robots": 5, "mapped": 3, "sites": 2, "users": 2 }],
  "warrantyExpiring": [{ "id": 299, "serialNo": "C40-2412-009", "warrantyUntil": "2027-01-05", "tenant": null }],
  "recentActivity": [{ "id": 1, "action": "MAPPED_SITE", "createdAt": "…", "robot": { "id": 293, "serialNo": "C40-2412-003" }, "tenant": { "id": 109, "name": "Acme Facilities" }, "site": { "id": 5, "name": "DLF Mall of India" }, "byUser": { "id": 238, "name": "Ravi Kumar" } }],
  "newestTenants": [{ "id": 114, "name": "Orbit Tech Park", "code": "orbit", "status": "ACTIVE", "createdAt": "…" }]
}
```

- `unmapped`: robots given to a tenant with no site. `inStock`: no tenant and not retired.
- `perTenant` lists tenants that have robots, sites or users, most robots first.
- `warrantyExpiring`: warranty ends within 60 days (or has ended), retired robots left out, up to 20.
- `recentActivity`: the last 12 robot assignment events. Online/offline counts come with the Keenon API.

## AMC/CMC contracts (super admin)

A contract belongs to one tenant and covers some of that tenant's robots. `state` comes from the dates:
`UPCOMING` (not started), `ACTIVE`, `EXPIRING` (ends within 60 days), `EXPIRED`. `daysLeft` is negative once it has ended.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/contracts?q=&tenant=&type=AMC\|CMC&state=&page=&pageSize=` | Soonest end date first. `summary` {active, expiring, expired, upcoming, total} ignores the `state` filter. |
| POST | `/api/admin/contracts` | `{ tenantId, type, contractNo, provider?, startDate, endDate, pmVisits?, pmVisitsDone?, value?, scope?, notes?, robotIds? }` → 201 `{ contract }` |
| GET | `/api/admin/contracts/:id` | `{ contract }` with `robots` [{ id, serialNo, site, withTenant }] (`withTenant` false if the robot has since left the tenant) |
| PATCH | `/api/admin/contracts/:id` | Any field except `tenantId`; `robotIds` replaces the covered robots. Changing `endDate` re-arms reminders. |
| DELETE | `/api/admin/contracts/:id` | For contracts entered by mistake. |
| GET | `/api/tenant/contracts` | The signed-in tenant's own contracts, read-only, without `value` and `notes`. |

Rules: `endDate` after `startDate`; `pmVisitsDone` ≤ `pmVisits`; robots must belong to the tenant (400); a robot cannot be on two contracts with overlapping dates (409, message names the robot and contract); `contractNo` unique (409). A tenant with contracts cannot be deleted (409).

`GET /api/admin/overview` also returns `contracts`: `{ active, expiredLast30Days, robotsWithoutContract, expiring: [contract…] }`.

## Audit log

Every change is recorded in `audit_logs` (who, what, when, from which IP; never passwords or tokens). Entries are never edited.

| Method | Path | Who |
|---|---|---|
| GET | `/api/admin/audit?q=&tenant=<id>\|platform&entity=TENANT\|USER\|ROBOT\|SITE\|CONTRACT&action=&hideLogins=true&from=YYYY-MM-DD&to=YYYY-MM-DD&page=&pageSize=` | Super admins: everything |
| GET | `/api/tenant/audit?…same filters except tenant` | Tenant admins: their own organisation only |

Response: `{ entries: [{ id, createdAt, action, entityType, entityId, entityLabel, summary, details, ip, actor: { id, name, role }, tenant: { id, name } }], total, page, pageSize, actions: [{ action, count }] }`.
`details` holds what changed, e.g. `{ "status": ["ACTIVE", "SUSPENDED"] }`. `actor.id` is null once that user is deleted; the name stays. `from`/`to` are India time days. Sign-ins and sign-outs are hidden unless `hideLogins=false` or `action=LOGIN`.

Actions: LOGIN, LOGIN_FAILED, LOGOUT, INVITE_ACCEPTED, PASSWORD_RESET, TENANT_SIGNED_UP, TENANT_CREATED/UPDATED/SUSPENDED/REACTIVATED/DELETED, USER_ADDED/UPDATED/ROLE_CHANGED/PASSWORD_SET/ACTIVATED/DEACTIVATED/LINK_SENT/DELETED, ROBOT_ADDED, ROBOTS_ADDED, ROBOT_UPDATED, ROBOT_STATUS_CHANGED, ROBOTS_ASSIGNED/UNASSIGNED, ROBOT_DELETED, SITE_ADDED/UPDATED/DELETED, ROBOTS_MAPPED/UNMAPPED, CONTRACT_ADDED/UPDATED/DELETED, CONTRACT_REMINDER_SENT.

## Super admin users

Super admins (Mobilise staff) manage each other. `tenantId` is always null for them; they sign in at `/admin/login`.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/users` | `{ users: [{ id, name, email, phone, role, status, hasPassword, lastLoginAt }], meId }` |
| POST | `/api/admin/users` | `{ name, email, phone?, sendInvite = true, password? }` → 201 `{ user, invite }`. Invite email is worded for super admins. |
| PATCH | `/api/admin/users/:id` | `{ name?, email?, phone?, status?, password? }`. A new password or deactivation signs them out everywhere. |
| POST | `/api/admin/users/:id/email-link` | Invite (no password yet) or reset link → `{ invite }` |
| DELETE | `/api/admin/users/:id` | Records they created stay (created-by becomes empty); the audit log keeps their name. |

Rules (409): you cannot deactivate or remove yourself; at least one active super admin must remain. Tenant users are not reachable here (404). Every change is audit-logged (SUPER_ADMIN_ADDED, SUPER_ADMIN_REMOVED, USER_DEACTIVATED, …).

## Sites and robots (tenant)

Tenant session required. Everyone in the tenant can read; only `TENANT_ADMIN` can write (403 otherwise). `backend/src/routes/tenantSetup.js`, called from `frontend/src/tenant/tenantApi.js`.

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/tenant/sites` | | `{ sites }` with `robotCount` |
| POST | `/api/tenant/sites` | `{ name, code?, address?, city?, floors?, contactName?, contactPhone?, status? }` | `{ site }` (201); names unique per tenant |
| PATCH | `/api/tenant/sites/:siteId` | any site field | `{ site }` |
| DELETE | `/api/tenant/sites/:siteId` | | `{ deleted }`; only sites with no robots |
| GET | `/api/tenant/robots` | | `{ robots }`: only this tenant's robots |
| POST | `/api/tenant/robots/map` | `{ robotIds: [], siteId: <id> \| null }` | `{ robots, changed }` |
| GET | `/api/tenant/fleet` | | Dashboard snapshot from stored telemetry, see below |
| GET | `/api/tenant/fleet/live?since=` | | Changes since the last poll |
| GET | `/api/tenant/robots/:robotId` | | `{ robot, warrantyDays, contracts, history }`: contracts without value; history only while with this tenant |
| PATCH | `/api/tenant/robots/:robotId` | `{ name }` (admin; empty clears) | `{ robot }` |

`GET /api/tenant/fleet` returns the dashboard snapshot in the `GET /api/fleet` shape at the top of this file, built from
stored telemetry (`backend/src/lib/fleetSnapshot.js`) for the tenant's robots at active sites. Ids: sites `S<id>`, robots by
serial number (`dbId` is the database id), tasks `T<id>`, faults `F<id>`. Extra fields: `real: true`, `telemetry`
(`simulator` or `keenon`), `fleetKey`, robot `maintenance`, and `counts` (why the dashboard is empty, including
`awaitingData` for robots with no telemetry yet).

`GET /api/tenant/fleet/live?since=<ISO>` returns `{ at, fleetKey, robots, tasks, faults, events }`: every robot's state and
the tasks, faults and events changed since `since`. Pass the previous `at` as the next `since`. When `fleetKey` differs from
the snapshot's, the browser reloads the snapshot (a robot was added, moved, renamed or unmapped).

```jsonc
// Robot
{ "id": 7, "serialNo": "C40-2412-101", "name": null, "manufacturer": "Keenon", "model": "KLEENBOT C40", "keenonDeviceId": null,
  "purchaseDate": "2026-12-01", "warrantyUntil": "2027-11-30", "notes": null, "status": "ACTIVE",
  "tenantId": 3, "tenant": { "id": 3, "name": "Skyline Malls", "code": "skyline-malls" }, "siteId": 2, "site": { "id": 2, "name": "Skyline Mall Noida" },
  "assignedAt": "…", "createdAt": "…", "updatedAt": "…" }
```

## Report downloads (tenant)

Everyone in the tenant. CSV with a UTF-8 BOM (opens cleanly in Excel), `Content-Disposition: attachment`.
Query: `from`, `to` (YYYY-MM-DD, default the last 30 days, at most a year), `site` (site id, optional), `robot` (robot id, optional). Days and times follow `TELEMETRY_TZ`.
Cells starting with `= + - @` are prefixed with `'` so spreadsheets don't run them as formulas.

| GET | `/api/tenant/reports/daily.csv` | One row per robot per day |
|---|---|---|
| GET | `/api/tenant/reports/tasks.csv` | Every cleaning task |
| GET | `/api/tenant/reports/faults.csv` | Every fault with downtime |

`GET /api/tenant/reports/tasks?days=7&site=<site id>&robot=<serial no.>` (JSON) is the task completion report's log for the
last `days` days (1 to 366, today included), newest first: `{ from, total, truncated, tasks: [{ id: "T<id>", rid: serial, zoneId,
mode, sched, dur, status, reason, area, startedAt, endedAt }] }`. At most 2,000 tasks; `truncated` says there were more
(the CSV has every row).

The dashboard keeps its Site, Robot and Period filters in the page address: `?site=S2&robot=<serial no.>&period=today|7d|30d`
(defaults left out), so a reload or a shared link keeps them.

## Maintenance upkeep (tenant)

Anyone on the tenant (admin or user) can record upkeep done on one of the tenant's robots. Each record is stored in
`maintenance_logs`, written to the audit log (`UPKEEP_RECORDED`), and resets the matching counters in `robot_states`.

| Method | Path | Body / query | Notes |
| --- | --- | --- | --- |
| POST | `/api/tenant/robots/:robotId/maintenance` | `{ component, action, note? }` | 201 `{ entry }`. 400 if the action does not fit the part, 404 if the robot is not the tenant's. |
| GET | `/api/tenant/maintenance` | `?robotId=&limit=` (default 100, max 500) | `{ entries: [{ id, robotId, serialNo, robotName, component, componentName, action, note, by, at }] }`, newest first. |

| Component | Allowed actions | Effect |
| --- | --- | --- |
| `fresh` | `REFILLED`, `CLEANED` | refilled: tank 100%; cleaned: days since clean 0 |
| `sewage` | `EMPTIED`, `CLEANED` | emptied: tank 0% |
| `dustbag` | `EMPTIED`, `REPLACED`, `CLEANED` | emptied or replaced: bag 0% |
| `battery` | `CLEANED` | days since clean 0 |
| `side`, `sweep`, `fiber`, `mop`, `scrub`, `stripF`, `stripR`, `hepa` | `CLEANED`, `REPLACED` | replaced: hours used and days since fitted back to 0 |

Every new day (in `TELEMETRY_TZ`) adds one day to each part's "days since cleaned" and "days since fitted".

## Team (tenant admin)

`TENANT_ADMIN` only (403 otherwise), always scoped to their own organisation. Same rules as the super admin's tenant-user
routes (`backend/src/lib/tenantUsers.js`): at least one active tenant admin remains, and you cannot change your own role,
deactivate or remove yourself, or set your own password here (use My profile).

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/tenant/team` | | `{ users, meId }` |
| POST | `/api/tenant/team` | `{ name, email, phone?, role = TENANT_USER, sendInvite = true, password? }` | `{ user, invite }` (201) |
| PATCH | `/api/tenant/team/:userId` | any of `name, email, phone, role, status, password` | `{ user }` |
| POST | `/api/tenant/team/:userId/email-link` | | `{ invite }` |
| DELETE | `/api/tenant/team/:userId` | | `{ deleted }` |

## My profile (any signed-in user)

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/auth/profile` | | `{ profile: { id, name, email, phone, role, lastLoginAt, createdAt, tenant } }` |
| PATCH | `/api/auth/profile` | `{ name?, phone? }` (email and role are changed by an admin) | `{ profile, session }` |
| POST | `/api/auth/password/change` | `{ currentPassword, newPassword }` | `{ changed: true }`; signs out other devices, keeps this one, emails a notice |

## Open items (from the BRD)

- Keenon API access and field names for cleaning logs, faults and component counters.
- Real values for `hardwareState / globalState / mainState / subState / childState` (shown as placeholders in robot panels).
- Map coordinate origin and floor-plan scale.
- Whether the dashboard should ever send commands to robots (currently view-only).
- Coverage per zone is simulated in `domain/metrics.js` (`zoneStat`) until the backend provides it.
- The simulator backfills past days as daily totals plus matching task rows (`dayTasks` in `telemetry/simulator.js`); robots seeded before that get their past tasks filled in once when the server starts.
