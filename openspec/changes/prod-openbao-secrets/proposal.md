# Proposal

## Why

On 2026-12-11 the owner removed the secrets from the Arcane-managed production
`.env` expecting them to be delivered from OpenBao — but the running prod
container had no OpenBao path, so boot hit the `SESSION_SECRET` fail-fast in
`src/config.ts` and santa.patates.club returned 502 for ~1h until the secrets
were restored. Keeping real secret values in the Arcane prod `.env` remains a
standing leak and rotation liability, and the "strip the .env" operation must
never again be guesswork. Owner decision: prod consumes its secrets from
OpenBao so the prod `.env` no longer carries them.

## What Changes

- Freeze the prod secret-delivery contract: the container fetches
  `secret/santa/prod/*` at start via the `santa-prod` AppRole (login → fetch →
  revoke token → exec), values in process memory only — the same trust model
  as the dev launcher (`with-santa-dev`) and the preprod CI fetcher
  (`preprod-secrets.sh`). The container-side mechanism is already merged on
  `main` (PR #61: `docker/prod-entrypoint.mjs` + `Dockerfile` ENTRYPOINT +
  `compose.yaml` bootstrap-only env); this spec ratifies it as **the** prod
  path and freezes its observable contract so the rollout can be verified
  against it.
- OpenBao layout for prod: `secret/santa/prod/*` blocks mirroring the preprod
  names (`app`, `pocketid/<client>`, `pocketid/brique_user`, `resend`,
  `github-app`); the prod PocketID client is a distinct client from staging,
  and the brick service-user credentials (`BRICK_CLIENT_ID`/`BRICK_CLIENT_SECRET`)
  come from `pocketid/brique_user` like every other mapped block.
- Required-vs-optional key matrix and fail-closed boot: missing required
  values, a half bootstrap pair, or an unreachable OpenBao abort the boot with
  a clear error that never contains secret values (never start
  half-configured).
- Arcane prod `.env` shrinks to structural values plus the OpenBao bootstrap
  (`BAO_ROLE_ID`/`BAO_SECRET_ID`) only — no secret-bearing values remain in
  the file; removing them is owner-managed cleanup, not a spec-mandated step.
- A zero-downtime cutover and rollback plan: the current `.env` keeps working
  until the OpenBao path is verified end-to-end; rollback is re-adding the
  secrets to the `.env` (the entrypoint passes through when no bootstrap is
  present).

## Capabilities

### New Capabilities

- `prod-secrets`: How the production deployment receives its secrets —
  AppRole fetch at container start, OpenBao `secret/santa/prod/*` layout,
  required/optional key matrix, fail-closed boot, Arcane `.env` boundary,
  cutover/rollback behaviour.

### Modified Capabilities

- None — `auth`, `santa-events` (email) and the other capabilities keep their
  existing requirements; this change only decides where prod's env values
  come from before `src/config.ts` validates them.

## Impact

- **Ops (primary)**: OpenBao prod-side prerequisites (`santa-prod` AppRole +
  read-only policy, remaining `secret/santa/prod/*` records — the
  `pocketid/brique_user` block is already provisioned for both environments —
  credentials stored outside the repo next to the dev role's) and the Arcane
  prod `.env` cutover are **owner actions, listed out-of-scope below**; agents
  never touch prod or Arcane.
- **Container image / compose**: already on `main` via PR #61
  (`docker/prod-entrypoint.mjs`, `Dockerfile` ENTRYPOINT, `compose.yaml`
  bootstrap + `openbao` network, `compose.preprod.yaml` file-based refs). This
  change is docs + verification; any code drift found against this spec is
  reconciled in the PR review, not by silent edits.
- **Docs**: README prod section, `.env.sample` prod note, and ops-skill
  references already describe the new model (PR #61); they must match the
  frozen wording of this spec.
- **Telemetry**: untouched — the OTEL endpoint stays a structural value in the
  Arcane env; this change attaches no telemetry requirement (dropped at review).
- **Risks**: the passthrough fallback (no bootstrap → app env untouched) is
  what turned the incident into a generic `config.ts` failure; the cutover
  order in `design.md` (bootstrap first, strip `.env` last, verify between
  every step) is the mitigation. OpenBao unavailability at boot now takes prod
  down with it — accepted trade-off, same as dev/preprod, mitigated by
  `restart: unless-stopped` and OpenBao living on the same host.
