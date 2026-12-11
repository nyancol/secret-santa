# Spec Delta

## Purpose

Define how the production deployment receives its secrets: an AppRole-based
fetch from OpenBao at container start (values in memory only), the
`secret/santa/prod/*` layout, the required-vs-optional key matrix with
fail-closed boot, the resulting boundary of the Arcane prod `.env`, and the
cutover/rollback behaviour that keeps prod available throughout.

## ADDED Requirements

### Requirement: Prod secrets are fetched from OpenBao at container start

The production container SHALL fetch its secret values from OpenBao at every
start when the AppRole bootstrap pair (`BAO_ROLE_ID` + `BAO_SECRET_ID`) is
present: AppRole login → read `secret/santa/prod/*` (KV v2) → revoke the
login token → exec the server with the fetched values as environment. Secret
values SHALL exist only in process memory and the child process environment.

#### Scenario: Vault-mode boot

- **WHEN** the prod container starts with `BAO_ROLE_ID` and `BAO_SECRET_ID` set
- **THEN** it authenticates with the `santa-prod` AppRole, fetches
  `secret/santa/prod/*`, revokes the AppRole token, and execs the server with
  the fetched values in its environment.

#### Scenario: Token does not outlive the fetch

- **WHEN** the fetch completes (or fails partway)
- **THEN** the AppRole token has been revoked best-effort before the server
  runs, and no OpenBao token remains in the server environment.

#### Scenario: Bootstrap SecretID is not retained

- **WHEN** the server process runs after a vault-mode fetch
- **THEN** `BAO_SECRET_ID` (and any `BAO_TOKEN`) is absent from its
  environment, so `docker inspect` cannot surface the SecretID.

#### Scenario: Vault values supersede deployment env

- **WHEN** a value is provided both by OpenBao and by the deployment
  environment under the same env name
- **THEN** the OpenBao value wins for the server process.

#### Scenario: Logs carry names, never values

- **WHEN** the entrypoint reports what it loaded or why it failed
- **THEN** messages name env vars and vault paths only (e.g. count of values
  loaded, missing key names); no secret value appears in stdout/stderr, and
  secret values are never written to disk.

### Requirement: OpenBao prod layout mirrors the preprod names

The prod KV v2 layout SHALL mirror the preprod/dev block names under
`secret/santa/prod/`: `app` (`app_origin`, `session_secret`),
`pocketid/<client>` (`issuer`, `client_id`, `client_secret`),
`pocketid/brique_user` (`client_id`, `client_secret` → `BRICK_CLIENT_ID`,
`BRICK_CLIENT_SECRET`), `resend` (`smtp_host`, `smtp_port`, `smtp_user`,
`api_key`, `smtp_secure`, `smtp_from`), `github-app` (`app_id`,
`private_key`, `installation_id`, `repo`). The `santa-prod` AppRole/policy
SHALL be read-only on `secret/santa/prod/*` only.

#### Scenario: Distinct prod PocketID client

- **WHEN** prod reads its OIDC values from `secret/santa/prod/pocketid/<client>`
- **THEN** the client id/secret differ from the staging client's, and the
  OIDC callback derives from the prod `app_origin`.

#### Scenario: Empty key is not an override

- **WHEN** a field is absent or blank in its OpenBao block
- **THEN** the container treats it as not provided (required → boot fails;
  optional → the app default applies), never as an empty value overriding a
  default.

#### Scenario: Brick service-user credentials from the vault

- **WHEN** the app needs the Brique service-user credentials
  (`BRICK_CLIENT_ID`/`BRICK_CLIENT_SECRET`, feature-gated by the structural
  `BRICK_ENABLED` value)
- **THEN** they come from `secret/santa/prod/pocketid/brique_user` at boot
  like every other mapped block; the block's fields are optional and
  `src/config.ts`'s existing rule (enabled brick requires the pair) stays the
  fail-fast gate.

### Requirement: Fail-closed boot on incomplete secrets

The prod boot SHALL fail loudly and never start half-configured: with the
bootstrap pair present, an incomplete pair, unreachable OpenBao, AppRole
login failure, a missing/empty block, or any missing required key SHALL abort
the boot with a clear error before the server starts.

#### Scenario: Required key matrix in vault mode

- **WHEN** the container boots in vault mode
- **THEN** the required keys are `APP_ORIGIN`, `SESSION_SECRET`,
  `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `SMTP_HOST`,
  `SMTP_PASS`, `FEEDBACK_GITHUB_APP_ID`, `FEEDBACK_GITHUB_PRIVATE_KEY`,
  `FEEDBACK_GITHUB_INSTALLATION_ID`; all other mapped keys are optional and
  fall back to the app's `config.ts` defaults.

#### Scenario: Missing required value aborts boot

- **WHEN** OpenBao lacks a required key (e.g. `resend/api_key`)
- **THEN** the container exits non-zero before the server starts, with an
  error naming the missing key(s) and the vault prefix, and no secret values.

#### Scenario: Half bootstrap pair aborts boot

- **WHEN** exactly one of `BAO_ROLE_ID` / `BAO_SECRET_ID` is set
- **THEN** the container exits non-zero with an error explaining the pair must
  be set together (or neither, for the env-file path).

#### Scenario: OpenBao unreachable aborts boot

- **WHEN** OpenBao cannot be reached at boot in vault mode
- **THEN** the container exits non-zero with an error naming the address and
  path attempted, and Docker's restart policy retries the boot.

#### Scenario: Email delivery pinned loud in vault mode

- **WHEN** the container boots in vault mode without an explicit `EMAIL_MODE`
- **THEN** delivery defaults to `smtp` so a missing SMTP host fails fast at
  boot instead of silently not sending (an explicit `EMAIL_MODE` still wins).

#### Scenario: config.ts remains the second gate

- **WHEN** the server process starts with the delivered environment
- **THEN** the existing `src/config.ts` production fail-fast rules
  (SESSION_SECRET 32+ chars, OIDC well-formedness, FEEDBACK all-or-none)
  still apply unchanged.

### Requirement: The Arcane prod env carries no santa app secret values

The Arcane-managed prod `.env` SHALL NOT contain secret values. It SHALL hold
only structural/non-secret values (ports, host, feature flags, telemetry
endpoint, playlist dir) and the OpenBao bootstrap pair (`BAO_ROLE_ID` +
`BAO_SECRET_ID`) — every secret-bearing value, including the brick
service-user credentials, arrives from OpenBao at boot.

#### Scenario: Stripped .env still boots green

- **WHEN** the app secret values are removed from the Arcane prod `.env` and
  the container restarts with the bootstrap pair present
- **THEN** prod boots green (health 200 with `db: ok`), with secrets served
  from OpenBao.

#### Scenario: Env content boundary

- **WHEN** the Arcane prod `.env` is reviewed
- **THEN** it holds structural values and the bootstrap pair only — no
  `SESSION_SECRET`, `OIDC_CLIENT_SECRET`, `SMTP_PASS`,
  `BRICK_CLIENT_SECRET`, or `FEEDBACK_GITHUB_PRIVATE_KEY` values.

### Requirement: Cutover without downtime and reversible

The rollout SHALL keep the existing `.env`-delivered secrets working until
the OpenBao path is verified end-to-end, and SHALL be reversible at every
step by re-adding the secrets to the Arcane prod `.env`.

#### Scenario: Ordered cutover

- **WHEN** the cutover proceeds
- **THEN** the order is: provision the OpenBao prod side → add the bootstrap
  pair to the Arcane env → redeploy and verify vault-mode boot; the container
  passes through untouched when the bootstrap pair is absent, and while both
  sources exist the OpenBao values win. Removing the remaining `.env` secret
  values afterwards is owner-managed cleanup outside this sequence — the spec
  does not mandate or gate it.

#### Scenario: Rollback

- **WHEN** the vault-mode boot cannot be verified or regresses
- **THEN** re-adding the previous secret values to the Arcane prod `.env` and
  removing the bootstrap pair restores the pre-cutover behaviour on the next
  redeploy (passthrough boot on `.env` values).

### Requirement: Missing-secret boot failure is observable

A fail-closed boot SHALL be observable from the outside: the container exits
non-zero quickly, Docker restart policy retries, and the health endpoint
never serves a half-configured app.

#### Scenario: Boot failure is visible in the prod watch

- **WHEN** the entrypoint aborts the boot for a missing required key
- **THEN** the health probe fails, container logs show the named-missing-key
  error, and no request reaches a half-configured server.
