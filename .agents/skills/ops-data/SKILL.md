---
name: ops-data
description: SQLite backup/restore for "secret-santa" — app-consistent snapshot endpoint + zerobyte volume backups (schedule is PLANNED, none exist yet; restores run ONLY on explicit order). Use when checking backup state, wiring the backup webhook, or restoring prod data after an explicit order.
---

# Secret-Santa Data Skill

> Orca guardrail: the `docker stop` / restore-into-volume / `docker start` +
> `docker exec` integrity-check sequence below is the SOLE exception to the
> router's "never restart/exec prod" rule, and runs ONLY on explicit order.
> Without one: assess + prepare the exact steps, do not execute.
> **Secret-Santa Planner** never touches this skill. See
> `.agents/SPEC_GATED_WORKFLOW.md` + router `ops` skill.

SQLite backup / restore for prod (`secret-santa_secret-santa-data`, WAL mode).
Two layers, one rule: the app itself writes the only SQLite file anyone is
allowed to copy, and restores replace prod data only on explicit order.

Sources of truth: the zerobyte UI/schedule, `src/backup/` (snapshot endpoint)
and `src/db/index.ts` (migrations).

## Backup layer 1 — app-consistent snapshot endpoint (implemented)

The app writes an app-consistent, integrity-checked snapshot of its live WAL
database on demand:

- **Contract:** `POST /api/v1/backup/snapshot`, header
  `Authorization: Bearer <SNAPSHOT_HOOK_TOKEN>`. Body: none required —
  zerobyte's default JSON backup-context body is tolerated and ignored
  (leave zerobyte's hook body field empty; do not point the webhook at a
  different endpoint).
- **Auth:** scoped hook secret (OpenBao `secret/santa/prod/backup`, field
  `hook_secret` → env `SNAPSHOT_HOOK_TOKEN` at boot; preprod twin
  `secret/santa/preprod/backup` via `.env.preprod`). NOT the user session
  gate, NOT public. Unset/empty token = endpoint disabled (404, fail closed);
  in production a non-empty token shorter than 32 chars fails the boot.
  Generate the secret as a single-line random string (32+ chars, no quotes
  or newlines — quoting would mangle it on the env-file path).
- **Non-2xx = fail closed:** any auth failure, concurrent snapshot (409),
  copy timeout, or failed `integrity_check` returns non-2xx — the calling
  webhook must then abort the volume snapshot job. Never back up on a
  non-2xx response.
- **Output:** `/data/app-backup.db` — written to a temp file in `/data`,
  fsynced, `PRAGMA integrity_check`ed (readonly), then atomically renamed.
  A failed snapshot never clobbers the previous good file. Single
  self-contained file, no `-wal`/`-shm` sidecars.
- **Duration:** seconds-scale for this db size. Measure with
  `curl -sS -o /dev/null -w '%{time_total}' -X POST -H "Authorization: Bearer $TOKEN" ...`;
  the zerobyte webhook timeout should be >= 60s.
- **Reachability (zerobyte → app):** prod publishes NO host port. The
  webhook must target the prod container directly on the shared docker
  network: origin `http://santa:3000`, path `/api/v1/backup/snapshot`
  (assumption: zerobyte is attached to a network that reaches the `santa`
  container). Fallback if the owner prefers not to attach zerobyte: the
  Caddy-public URL `https://santa.patates.club/api/v1/backup/snapshot`.
  If zerobyte refuses the target, check its `WEBHOOK_ALLOWED_ORIGINS`
  outbound allowlist (default: none = unrestricted; add `http://santa:3000`
  there if the owner enables it).

## Backup layer 2 — zerobyte volume snapshots (PLANNED, not active)

**No nightly zerobyte snapshots of prod exist yet.** Earlier versions of this
skill claimed otherwise — that was wrong; treat any claim of existing
schedule as stale until verified in the zerobyte UI.

PLANNED (owner decision, not yet created — agents never create zerobyte
resources/schedules/credentials):

- Schedule: nightly **03:40 Europe/Paris**
- Retention: **keepLast 10**
- Source: prod volume `secret-santa_secret-santa-data` → repo
  `secret-santa-in-pi` (source name `Secret-Santa`)
- Pre-backup webhook: the snapshot endpoint above — the job only snapshots
  the volume after the app confirms `app-backup.db` is freshly written and
  verified; non-2xx aborts the job.

Once the schedule exists, the freshness check is:

- Fresh = newest snapshot for source `Secret-Santa` in repo `secret-santa-in-pi`
  is younger than 26h and contains `app-backup.db`. Check in the zerobyte UI
  snapshot list.
- If stale or failing: state repo, last-good snapshot age, and the job
  error — then fix the job in zerobyte.

Until then, treat prod as having NO automated backups; ad-hoc snapshots only.

## Restore

Rehearsal first: restore into an empty scratch volume, serve it with a
scratch container (never the prod container, never the preprod volume), run
the integrity + health checks below, and only then trust the procedure.
`secret-santa-preprod-data` is never a restore source or target for prod.

A REAL restore of the prod volume (explicit order only):

```bash
docker stop secret-santa
# 1. QUARANTINE the old database trio — move aside so an old WAL cannot
#    replay over the restored data (a stale -wal next to a fresh app.db
#    would corrupt it):
docker run --rm -v secret-santa_secret-santa-data:/data secret-santa:latest \
  sh -c 'cd /data && for f in app.db app.db-wal app.db-shm; do
           [ -f "$f" ] && mv "$f" "$f.quarantined-$(date +%Y%m%d-%H%M%S)"; done'
# 2. Place the restored snapshot as app.db (the zerobyte-restored volume
#    contains the app-written /data/app-backup.db; snapshots taken before
#    the snapshot endpoint existed have no such file — escalate instead of
#    promoting a raw live app.db copy, which carries WAL-replay risk):
docker run --rm -v secret-santa_secret-santa-data:/data secret-santa:latest \
  sh -c 'cd /data && mv app-backup.db app.db'
# 3. integrity_check BEFORE start:
docker run --rm -v secret-santa_secret-santa-data:/data secret-santa:latest \
  node -e "const D=require('better-sqlite3');const db=D('/data/app.db',{readonly:true});console.log(db.prepare('PRAGMA integrity_check').get());db.close()"
docker start secret-santa
# 4. Health:
curl -sS https://santa.patates.club/api/health  # want 200 {"status":"ok","db":"ok",...}
```

- Never start the app on a snapshot that has not passed `integrity_check`.
- If the restored snapshot itself fails integrity_check, quarantine it too
  and escalate — do not start the app on a bad file.
- Report only counts and verdicts; never dump row contents beyond what the
  API already exposes.

### Migration-safety note (for `ops-incident` rollbacks)

Migrations are additive-only (`src/db/index.ts`, `__migrations` table):
`CREATE TABLE`, `ALTER TABLE ... ADD COLUMN`, `CREATE INDEX` replay safely.
Any `DROP`, `RENAME`, or table-rebuild migration blocks automatic revert —
restore `/data` from backup first, then revert on main and cut the patch
release that promotes it to `production` (see `ops-incident`).

### What NOT to do

- Never restore without an explicit order; without one: produce the
  assessment and prepare the exact restore steps, do not execute them.
- Never restore a snapshot that failed `integrity_check` without flagging
  it and proposing the previous snapshot instead.
- Never mix preprod and prod data (no cross-volume restores, no prod →
  preprod copies outside documented demo seeding).
- Never claim a zerobyte schedule/snapshot exists — check the zerobyte UI;
  as of 2026-12 the schedule is planned only.
- Agents never create zerobyte resources, schedules or credentials, and
  never create or store secret values (the hook token lives in OpenBao,
  owner-managed).

## Not in scope (vs 1001-restaurants)

- The reference `ops-data` skill also covers ad-hoc Google Places snapshot
  refresh sweeps (per-place M2M `POST /api/places/:id/refresh`). Secret-santa
  has no billable upstream and no refresh endpoint — that part is
  intentionally not ported. Re-add it if a refresh-style endpoint lands.
- The Christmas playlist directory (`/data/playlist`, host-mounted read-only)
  is NOT covered by the snapshot endpoint or the planned zerobyte schedule.
  Losing it only costs the music toggles and is an accepted exposure — out
  of scope until the owner says otherwise.
