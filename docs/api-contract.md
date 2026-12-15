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
The backend should set an httpOnly session cookie on login; the frontend stores only the returned profile.
Errors return a non-2xx status with `{ "message": "…" }`, which the form shows as is.

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/api/auth/tenant/login` | `{ email, password }` (the backend finds the user's tenant from the email, so emails are unique across tenants) | session |
| POST | `/api/auth/admin/login` | `{ email, password }` | session |
| POST | `/api/auth/tenant/signup` | `{ orgName, workspace, fleetSize, name, email, phone, password }` | `{ tenant: { id, name } }` |
| POST | `/api/auth/logout` | `{}` | `{}` |

Session shape:

```jsonc
{ "role": "tenant" | "superadmin",
  "user": { "name": "Priya Sharma", "email": "priya@acme.com" },
  "tenant": { "id": "acme-facilities", "name": "Acme Facilities Pvt Ltd" } }   // null for superadmin
```

`workspace` is the tenant's unique, URL-safe ID (3–32 chars, lowercase letters, digits, dashes). Signup returns 409 if the workspace ID or the email is already in use.

## Open items (from the BRD)

- Keenon API access and field names for cleaning logs, faults and component counters.
- Real values for `hardwareState / globalState / mainState / subState / childState` (shown as placeholders in robot panels).
- Map coordinate origin and floor-plan scale.
- Whether the dashboard should ever send commands to robots (currently view-only).
- Coverage per zone is simulated in `domain/metrics.js` (`zoneStat`) until the backend provides it.
