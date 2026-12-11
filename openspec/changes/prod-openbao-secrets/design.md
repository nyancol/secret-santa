# Design

## Context

Three sibling patterns already deliver secrets without env files; prod now
adopts the same trust model:

- **Dev** — `.agents/skills/dev-env/SKILL.md` + `~/.local/bin/with-santa-dev`:
  AppRole login with `santa-dev` (credentials outside every repo at
  `~/.config/openbao/santa-dev/`), fetch `secret/santa/dev/*` per launch,
  `bao token revoke -self` immediately, `exec` the command with values in
  memory. Nothing on disk; no `.env.dev` exists anymore.
- **Preprod** — `.agents/skills/ops-preview/scripts/preprod-secrets.sh`:
  GitHub Actions OIDC → `auth/github` role `santa-preprod` (audience
  `openbao`), KV v2 reads of `secret/santa/preprod/<sub>` (`app`,
  `pocketid/client_u2m`, `resend`, `github-app`), assembled into a `0600`
  `.env.preprod`, fail-fast on required keys. (Preprod keeps a file because CI
  assembles it per run and compose consumes it — a model prod is deliberately
  not copying.)
- **Prod (mechanism already merged)** — PR #61 (`090cbe1`, merged 2026-12-09)
  added `docker/prod-entrypoint.mjs` (AppRole login → fetch
  `secret/santa/prod/*` → revoke → exec, dependency-free, fully covered by
  `tests/prod-entrypoint.test.ts`), the `Dockerfile` ENTRYPOINT, and the
  `compose.yaml` rewrite (no secret-bearing refs; `BAO_*` bootstrap +
  `openbao` network). `src/config.ts` keeps its production fail-fast rules
  (SESSION_SECRET 32+ chars, OIDC well-formedness, FEEDBACK all-or-none) as
  the second gate.

**Deployment state vs repo state (the incident, precisely):** the mechanism
is on `main`, but the *running* prod predates it — the latest release tag
`v0.14.0` was cut from `e55f1fd`, before `090cbe1`, and Arcane had not put a
post-#61 image (plus a provisioned OpenBao prod side) in place. On 2026-12-11
the owner stripped the Arcane prod `.env` expecting OpenBao delivery; the
running container had no fetch step, reached `src/config.ts` with no
`SESSION_SECRET`, failed fast, and santa.patates.club 502'd for ~1h until the
secrets were restored. So "prod has no OpenBao path" is true of the deployed
 estate, not of `main` — this spec ratifies the merged mechanism and plans the
cutover that makes it live.

**Arcane (deploy owner) facts** that constrain the alternatives: Arcane
manages project `.env` files and a Variables page whose values — even when
marked "secret" — are *written as plaintext into `.env.global`* on the host
("Protect that directory on the destination host", Arcane docs). It has no
OpenBao/external-secret integration; the closest capability is GitOps
pre-deploy lifecycle hooks (repo-trusted scripts in a throwaway runner,
disabled by default, explicitly flagged by Arcane as an injection risk for
anyone who can push to the repo).

## Goals / Non-Goals

**Goals:**

- One prod secret path: AppRole fetch at container start, mirroring dev —
  values in memory, token revoked, nothing on disk, nothing in the Arcane env.
- Freeze the observable contract (layout, required/optional matrix,
  fail-closed behaviour) so the cutover can be verified against this spec.
- Cutover with zero avoidable downtime and a one-step rollback.

**Non-Goals:**

- No changes to `src/` behaviour: `config.ts` remains the validating gate; the
  entrypoint only *delivers* env. (Docs-only spec phase; container-side code
  is already merged.)
- No preprod/dev model changes (preprod keeps CI-assembled `.env.preprod`; dev
  keeps the launcher).
- No OpenBao server-side work in this change (owner prerequisites below).
- No Arcane configuration changes by the agent (Arcane is owner-operated).

## Decisions

**D1. Delivery mechanism: AppRole fetch at container start (chosen).**
`santa-prod` AppRole; the bootstrap pair (`BAO_ROLE_ID` + `BAO_SECRET_ID`) is
held by Arcane outside the repo; the entrypoint logs in, fetches
`secret/santa/prod/*` in memory, revokes the token immediately, then execs the
server. This is exactly the dev launcher's trust model (`with-santa-dev`),
re-expressed for an unattended container, and it is the mechanism PR #61
already implemented and unit-tested. Rationale: it runs on *every* container
start (Arcane redeploy, manual `docker restart`, crash restart) with no
external orchestration; rotation in OpenBao applies on next boot; the only
long-lived secret value on the host is the bootstrap pair itself.

*Ruled out:*

- **Arcane-native fetch** — does not exist: no OpenBao integration; Arcane
  "secret" Variables still land as plaintext in `.env.global` (same exposure
  class the owner is eliminating); a GitOps pre-deploy lifecycle hook could
  run a fetch script, but it is repo-trusted code (Arcane's own CAUTION),
  runs only on GitOps syncs (a manual restart would not re-fetch), writes
  fetched values into project files/env (disk), and adds an Arcane
  admin-level setting to maintain. Rejected.
- **Compose-level wrapper** (a `command:`/sidecar fetch instead of the image
  ENTRYPOINT) — the Dockerfile ENTRYPOINT travels with the image, so *every*
  start path is covered and the fetch cannot be bypassed or misordered by a
  compose override; a compose-level wrapper would be skipped by any
  `docker run`/restart that does not go through compose, and would duplicate
  process-tree handling the entrypoint already owns (signal forwarding, exit
  codes, SECRET_ID scrub). Rejected.
- **0600 temp-file fallback** (fetch to a root/app-readable file, point the
  app at it) — contradicts the sibling patterns' memory-only invariant; the
  file outlives the fetch (cleanup trap on crash/kill), adds permission and
  multi-process failure modes, and buys nothing: the app reads
  `process.env`. The preprod file exists only because CI assembles it for a
  *different* consumption model; prod has no such constraint. Rejected — no
  fallback: vault mode or fail-closed.
- **Status quo (secrets in the Arcane `.env`)** — the incident's root
  liability; plaintext values in a deploy-managed file with no rotation story.
  Rejected (this change exists to remove it).

**D2. OpenBao layout: `secret/santa/prod/*`, mirroring preprod names.**

| Block | Fields | → env |
| --- | --- | --- |
| `app` | `app_origin`, `session_secret` | `APP_ORIGIN`, `SESSION_SECRET` |
| `pocketid/<client>` | `issuer`, `client_id`, `client_secret` | `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` |
| `pocketid/brique_user` | `client_id`, `client_secret` | `BRICK_CLIENT_ID`, `BRICK_CLIENT_SECRET` |
| `resend` | `smtp_host`, `smtp_port`, `smtp_user`, `api_key`, `smtp_secure`, `smtp_from` | `SMTP_*` (`api_key` → `SMTP_PASS`) |
| `github-app` | `app_id`, `private_key`, `installation_id`, `repo` | `FEEDBACK_GITHUB_*` |

- The prod PocketID client is a **distinct client** from staging (own
  registration, own secret; callback derives from the prod `app_origin`) —
  same block name `pocketid/client_u2m`, different prefix (`santa/prod` vs
  `santa/preprod`) and different client record, exactly as dev and preprod
  already do under their prefixes.
- `pocketid/brique_user` holds the Brique service-user's PocketID
  client-credentials pair; the owner has already provisioned it for both
  environments (`secret/santa/prod/pocketid/brique_user` and
  `secret/santa/preprod/pocketid/brique_user`). Its fields are optional:
  `BRICK_ENABLED` stays a structural env value and `config.ts`'s existing
  rule (enabled brick requires the pair) remains the fail-fast gate. Wiring
  preprod consumption (`.env.preprod` assembly) is out of scope here.
- Reach OpenBao by container name on the shared `openbao_default` network
  (`BAO_ADDR` default `http://openbao:8200`) — the same pattern the preprod CI
  fetcher adopted when the runner joined that network (commit `24892c9`).
  `VAULT_KV_MOUNT` (default `secret`) and `VAULT_PREFIX` (default
  `santa/prod`) keep the layout overridable without code changes.
- Absent/blank field = "not provided" (required → fail-closed; optional →
  app default), never an empty-string override.

**D3. Required vs optional keys; fail-closed boot identical in spirit to
`config.ts` + `preprod-secrets.sh`.** With the bootstrap pair present, the
boot aborts (non-zero, before the server starts) on: half a bootstrap pair,
unreachable OpenBao, AppRole login failure, a missing/empty block, or any
missing required key — with an error naming keys/paths only.

- **Required (10):** `APP_ORIGIN`, `SESSION_SECRET`, `OIDC_ISSUER`,
  `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `SMTP_HOST`, `SMTP_PASS`,
  `FEEDBACK_GITHUB_APP_ID`, `FEEDBACK_GITHUB_PRIVATE_KEY`,
  `FEEDBACK_GITHUB_INSTALLATION_ID`.
- **Optional (7):** `SMTP_PORT`, `SMTP_USER`, `SMTP_SECURE`, `SMTP_FROM`,
  `FEEDBACK_GITHUB_REPO`, `BRICK_CLIENT_ID`, `BRICK_CLIENT_SECRET` — fall back
  to `config.ts` defaults; the brick pair is feature-gated by the structural
  `BRICK_ENABLED` value.
- Two deliberate hardenings vs the preprod required list
  (`SESSION_SECRET`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `SMTP_PASS`,
  `FEEDBACK_GITHUB_PRIVATE_KEY`): prod also requires `OIDC_ISSUER` (login
  cannot degrade gracefully without it) and the numeric GitHub App pair
  (`APP_ID`/`INSTALLATION_ID` — feedback is a prod capability; config.ts would
  503 it, vault mode refuses to boot without it instead). In vault mode
  `EMAIL_MODE` defaults to `smtp` (explicit value wins) so a missing
  `SMTP_HOST` is loud at boot, matching the preprod pin. `config.ts` remains
  the second, independent gate.

**D4. Arcane prod `.env` boundary.** After cutover the file holds:

- structural values (`PORT`, `NODE_ENV`, `HOST`, `DATABASE_PATH`,
  `COOKIE_SECURE`, `TRUST_PROXY`, `OTEL_*`, `ADS_*`, `PLAYLIST_*`,
  `FEEDBACK_GITHUB_REPO` if overridden, …);
- the OpenBao bootstrap pair `BAO_ROLE_ID` + `BAO_SECRET_ID` (the only
  secret-bearing values Arcane must hold — they *are* the fetch credential).

No secret-bearing app values remain: the brick service-user pair arrives from
`secret/santa/prod/pocketid/brique_user` at boot like every other mapped
block (already provisioned by the owner for both environments), so the Arcane
env's last non-bootstrap secret is gone. The `compose.yaml` `BRICK_*`
references/comment are aligned with the vault-sourced model during
implementation (the refs may stay; the vault overlay wins).

Known docs drift to reconcile during implementation: the `compose.yaml`
header says the bootstrap may be supplied "optionally `*_FILE`", but the
merged entrypoint reads the pair as plain env values only — either implement
`*_FILE` support or fix the comment (task 1.3).

**D5. Rollout: no downtime, verify between every step, one-step rollback.**
See Migration Plan. Two properties make this safe: the entrypoint passes
through untouched when the bootstrap pair is absent (so adding `BAO_*` is the
only activation switch), and fetched vault values supersede same-named `.env`
values while both exist (so stale `.env` copies are inert, not authoritative).

**D6. Secrets hygiene (non-negotiable, mirrors the family rules).** Values
only in process memory/env; logs carry names, counts and vault paths, never
values; `revoke-self` is best-effort but always attempted (success *and*
failure paths); `BAO_SECRET_ID` (and any `BAO_TOKEN`) is deleted from the
child environment so `docker inspect` cannot surface the SecretID on the
long-running server process; error messages never embed fetched values.
Agents report presence/shape only (e.g. "SESSION_SECRET set, length ok").

## Risks / Trade-offs

- [OpenBao down at boot takes prod down] → accepted trade-off, identical to
  dev/preprod; mitigated by OpenBao living on the same host/docker networks,
  `restart: unless-stopped` retrying the boot, and the fail-closed error
  naming the address so diagnosis needs no secret access.
- [Passthrough trap recurs: someone strips `.env` secrets *before* the
  bootstrap pair exists] → the exact Dec 11 failure mode; the cutover order
  makes bootstrap-first mandatory, the spec's cutover requirement encodes the
  order, and the incident runbook (`ops-incident`) already treats
  "re-add `.env` secrets" as the rollback.
- [Stale duplicate values linger in the Arcane `.env` after cutover] →
  harmless while present (vault wins) but invites drift; removing them is
  owner-managed cleanup (the owner does it before/after redeploys at their
  discretion), and the env-content-boundary requirement makes the post-state
  reviewable.
- [Boot-time fetch adds a startup dependency and ~latency before listen] →
  bounded: 5 KV reads + 1 login over the shared docker network; healthcheck
  `start_period` already tolerates it.
- [AppRole SecretID rotation/leak] → SecretID is single-scope (bootstrap
  only), stored with the dev role credentials outside every repo; rotation in
  OpenBao requires only an Arcane env update at the next redeploy.

## Migration Plan

Owner-executed (agents never touch prod or Arcane); the PR carries this as
the runbook.

1. **Prerequisites (out of scope, owner):** in OpenBao — create the
   `santa-prod` AppRole + read-only policy on `secret/santa/prod/*`; populate
   the blocks per D2 (distinct prod PocketID client; `pocketid/brique_user`
   is already provisioned for both environments); store `role_id`/`secret_id`
   where the dev role's live (outside every repo).
2. **Baseline:** prod runs as today on `.env` secrets (no behaviour change
   from this spec until step 3).
3. **Activate:** add `BAO_ROLE_ID` + `BAO_SECRET_ID` to the Arcane prod env;
   redeploy. Entry point now runs vault mode; vault values supersede the
   still-present `.env` copies.
4. **Verify (gate):** `/api/health` 200 `db: ok`; OIDC login round-trips;
   publish email sends (SMTP_HOST present); feedback issue created; boot logs
   show `Loaded N values from OpenBao (secret/santa/prod)` and no secret
   values. Cutover complete — the spec's mandated sequence ends here.
5. **Cleanup (owner-managed, outside the mandated sequence):** the owner
   removes the remaining secret values from the Arcane prod `.env` at their
   discretion (before or after redeploys); while they linger, vault values
   supersede them, so timing carries no correctness risk.
6. **Rollback (any step):** re-add the previous secret values to the Arcane
   prod `.env` and remove the bootstrap pair; redeploy → passthrough boot on
   `.env` values, the exact pre-cutover behaviour.

## Open Questions

- Whether the `*_FILE` bootstrap variant should be implemented (Arcane docker
  secrets style) or the compose comment corrected: deferrable docs/code
  reconciliation inside the frozen contract (task 1.3 decides with the
  maintainer in PR review).
