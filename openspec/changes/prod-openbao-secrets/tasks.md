# Tasks

The container-side mechanism is already merged on `main` (PR #61:
`docker/prod-entrypoint.mjs`, `Dockerfile` ENTRYPOINT, `compose.yaml`,
`tests/prod-entrypoint.test.ts`). Implementation here means: extend the fetch
map for the brick credentials, verify the mechanism against this frozen spec,
reconcile drift, and deliver the cutover runbook — small, testable steps.
Owner-executed OpenBao/Arcane work stays out of scope (see Workflow
follow-up).

## 1. Spec conformance of the merged mechanism

- [x] 1.1 Extend `docker/prod-entrypoint.mjs` `SECRET_MAP` with the `pocketid/brique_user` block (`client_id` → `BRICK_CLIENT_ID`, `client_secret` → `BRICK_CLIENT_SECRET`), keep the pair out of `REQUIRED_ENVS` (feature-gated by the structural `BRICK_ENABLED`; `config.ts`'s enabled-requires-pair rule stays the gate), and align the `compose.yaml` `BRICK_*` comment with the vault-sourced model (refs may stay; the vault overlay wins). Verify new `tests/prod-entrypoint.test.ts` cases (fields mapped, absent fields produce no overlay entry, pair not required) and `mise run check` green.
- [x] 1.2 Cross-check `docker/prod-entrypoint.mjs` against the frozen spec: `SECRET_MAP` matches the D2 layout table (block/field → env, including `pocketid/brique_user`), `REQUIRED_ENVS` matches the D3 required list (10 keys), absent/blank field = not provided, vault values supersede inherited env, `BAO_SECRET_ID`/`BAO_TOKEN` scrubbed from the child env, revoke attempted on success and failure, logs carry names/paths only — and `tests/prod-entrypoint.test.ts` covers each fail-closed case (missing required key naming keys+prefix, half bootstrap pair, unreachable OpenBao, login failure, missing block, passthrough without bootstrap, `EMAIL_MODE=smtp` default). Reconcile any drift in this PR (code fix or spec wording via PR review, never a silent divergence) and verify `mise run check` passes.
- [x] 1.3 Resolve the `*_FILE` drift: the `compose.yaml` header says the bootstrap pair may arrive "optionally `*_FILE`" but the entrypoint reads plain env values only. Default action: correct the comment to match the implemented plain-env bootstrap; implementing `*_FILE` support only if the maintainer asks (spec amendment in PR review). Verify by grep that comment and behaviour agree.
- [x] 1.4 Confirm the docs describe the frozen contract and nothing more: README prod section (AppRole fetch, bootstrap-only Arcane env), `.env.sample` PROD NOTE, and the ops-skill references updated by PR #61 — wording aligned to the spec tables, no behaviour claims beyond it. Verify by read-through against `specs/prod-secrets/spec.md` and `mise run check` (format/lint) green.

## 2. Cutover readiness

- [x] 2.1 Verify the prod compose contract locally (no OpenBao needed): `docker compose -f compose.yaml config` with structural-only env renders no secret-bearing env refs, includes `BAO_ADDR`/`BAO_ROLE_ID`/`BAO_SECRET_ID`/`VAULT_*` entries and the external `openbao_default` network, and `compose.preprod.yaml` still carries the file-based secret refs for preprod only. Verify with the rendered config output attached in the PR.
- [ ] 2.2 Deliver the owner runbook as a PR checklist distilled from design.md Migration Plan: OpenBao prerequisites (`santa-prod` AppRole + read-only policy, populate the remaining `secret/santa/prod/*` blocks with a distinct prod PocketID client — `pocketid/brique_user` is already provisioned for both environments — store credentials outside the repo), activation (add `BAO_*` to the Arcane env, redeploy), verification gate (health 200 `db: ok`, OIDC login, publish email, feedback issue, boot log `Loaded N values from OpenBao`), and the one-step rollback (re-add `.env` secrets, remove bootstrap pair); note that removing the leftover `.env` secret values is owner-managed cleanup outside the mandated sequence. Verify the checklist exists in the PR and every step names its own verification.

## 3. Gate

- [ ] 3.1 Full verification before marking the PR ready for review: `mise run check` (typecheck + lint + format:check + vitest, 85/70/80/80 coverage) green locally and `ci.yml` + `sast.yml` green on the PR. Verify by the PR checks page.

## Workflow follow-up

Reference for after the human merges — owner-executed, agents never touch
prod or Arcane:

- Owner prerequisite in OpenBao: create the `santa-prod` AppRole + read-only
  policy on `secret/santa/prod/*`; populate `app`, `pocketid/<client>`
  (distinct prod client), `resend`, `github-app` per D2 (`pocketid/brique_user`
  already provisioned for both environments); store the `role_id`/`secret_id`
  where the dev role credentials live (outside every repo).
- Owner cutover per design.md Migration Plan (baseline → activate → verify),
  with the incident rollback (`ops-incident`: re-add `.env` secrets) available
  at every step; leftover `.env` secret cleanup is owner-managed.
- Follow-up tracked separately: `*_FILE` bootstrap support if wanted.
