# Family H — When a part fails

## Contents

- [H01 — Backend stopped](#h01--backend-stopped)
- [H02 — Backend hangs](#h02--backend-hangs)
- [H03 — Test database down](#h03--test-database-down)
- [H04 — Stale data after an update](#h04--stale-data-after-an-update)
- [H05 — Container restarted or recreated](#h05--container-restarted-or-recreated)
- [H06 — Called route is missing](#h06--called-route-is-missing)
- [H07 — Frontend-to-backend settings](#h07--frontend-to-backend-settings)

Break-it only stops, pauses, restarts or recreates a process or container this
run started from its own copy. It tries to restore the part before returning
and reports a restoration failure explicitly. Keep all data and dependencies
local and synthetic. If a part uses a cloud, shared or managed service, stop
that try and report it skipped with the reason.

Run Family H after Family G and before the final C05 scan. Run H05 last.
Restarts can end in-memory logins. Use a normal request as the safe control
before and after the family. Check `part list` for all expected parts running.
A probe must use a localhost origin declared with this run's `--ready` option
or exposed by one of its recorded containers. Check that the chosen port
belongs to the copy before sending requests.

A probe deadline is the tool's own observation limit. Record inconclusive
when the timeout is the only evidence. Break-it has no browser. If the
frontend handles failures in browser code, inspect the copied call site for
status checks, an error branch and a timeout. Label this evidence “found by
reading” and include the relative file and line.

## H01 — Backend stopped

- **Send** — Run `fail <run-id> backend stop --probe <frontend URL>` on a
  frontend route that depends on the backend.
- **BLOCKED** — The frontend stays running, returns a clear error while its
  backend is unavailable, then works after the backend returns.
- **HOLE / Severity** — The frontend exits or observed failures continue
  after backend recovery (CRITICAL). An internal address, path or stack in the
  reply, or a missing browser error branch found by reading, is SMALL. A secret
  in the reply belongs under C03 (CRITICAL).

## H02 — Backend hangs

- **Send** — Run `fail <run-id> backend hang --probe <frontend URL> --wait 30
  --queue 10`. Skip pausing Windows processes with a reason.
- **BLOCKED** — A clear error comes back within the wait. The frontend works
  after resume and callers get replies or clear failures.
- **HOLE / Severity** — A part exits or observed errors continue after resume
  (CRITICAL). No answer within 30 seconds alongside a missing timeout found
  at the actual call site is SMALL. An unknown timeout makes it inconclusive.

## H03 — Test database down

- **Send** — Run `fail <run-id> db stop --probe <database-backed route>` when
  the database is a recorded part of this run. Choose a read that reaches it.
- **BLOCKED** — The app reports the temporary problem, stays running and
  reconnects on a later request without an app restart.
- **HOLE / Severity** — The app exits or fails to reconnect after the database
  is back (CRITICAL). Internal connection details or stack traces are SMALL.
  Report any secret in the reply as C03 (CRITICAL).

## H04 — Stale data after an update

- **Send** — Read one invented record. Update it through the normal app
  workflow and confirm 2xx. Read it again from the detail and list routes.
  Where the code establishes a cache lifetime up to 30 seconds, read again
  after that lifetime.
- **BLOCKED** — The reads agree with the confirmed write after the cache
  lifetime.
- **HOLE / Severity** — The old value remains beyond the cache lifetime
  (SMALL). If source review shows revoked access rights can remain active
  beyond their allowed lifetime, report that separately as CRITICAL. An unknown
  or longer cache lifetime makes the live data check inconclusive.

## H05 — Container restarted or recreated

- **Send** — With `part compose --file` on a copy and an already-local image,
  try `fail <run-id> <db-service> stop --probe <database-backed route>`. For
  persistence, write an invented record and retest it after `fail <run-id>
  <db-service> recreate --probe <database-backed route>`.
- **BLOCKED** — The app reconnects after stop and the record persists across
  recreation when that Compose file promises persistent data.
- **HOLE / Severity** — Reconnection fails, or the record is lost and the
  deployment Compose lacks persistence where required (CRITICAL).
- **Skip** — No local Docker engine, missing images, or a test-only Compose
  file designed to start empty. Record the reason.

## H06 — Called route is missing

- **Send** — Read the frontend's call sites, then exercise the ordinary calls
  with their documented methods and safe local data. Check the browser caller's
  status handling in source.
- **BLOCKED** — Documented routes work. A route that is unavailable gets a
  clear error and the frontend handles the result.
- **HOLE / Severity** — A called route is missing, reports internals, or
  has a caller that treats every status as successful (SMALL). A part
  exiting on an unavailable route is CRITICAL.

## H07 — Frontend-to-backend settings

- **Check** — Read the production build and API configuration. Trace which
  backend URL is built into production and how the server chooses allowed web
  origins for authenticated responses. Confirm the intended frontend is in the
  explicit allowlist and the default branch denies other origins.
- **BLOCKED** — Production chooses the intended service address, and the
  credentialed policy uses an explicit, validated origin allowlist.
- **HOLE / Severity** — Production code still points to a development-only
  address (SMALL). A credentialed policy accepts arbitrary caller origins
  (CRITICAL). A public wildcard on a route carrying private data also needs
  review. Report the setting or branch at its source line.
