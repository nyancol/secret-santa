# Design

## Context

See proposal.md Why. Current state: Fastify 5 + static `public/` UI (no bundler), session-cookie gate on `/api/v1/*` with `{error, details?}` shape and 422 validation (`src/app.ts`), global 600/min rate limit + per-route presets and Origin/Referer CSRF guard (`src/security.ts`), helmet CSP `scriptSrc 'self'`, i18n via `i18n.js` (en/fr/ga). Templates `.github/ISSUE_TEMPLATE/bug.yml` and `feature.yml` define the target body shapes. No GitHub credential or feedback route exists today.

## Goals / Non-Goals

**Goals:**
- Authenticated-only footer feedback filing one GitHub issue per request via App installation token minted per request (preprod + prod).
- Template-faithful bodies, immediate localized result, no secret or upstream leak.

**Non-Goals:**
- Anonymous feedback, screenshot/file upload, issue comments/editing, dedupe/threading, queue/retry workers, offline draft sync.

## Decisions

- **Endpoint `POST /api/v1/feedback` (additive, session-gated).** Follows existing `/api/v1/*` guard and error shape; body `{type: "bug"|"idea", title, observed?, expected?, repro?, problem?, done?}` with server-side trim + length check (title ≤140, each body field ≤1000) → 422 `validation_error`. Returns `201 {number, url}`. Alternative (new `/api/feedback/*` namespace) rejected: breaks versioned-API convention.
- **GitHub App, mint-per-request, no storage.** New `src/feedback/github-app.ts` mints a JWT from App ID + PEM then exchanges for an installation token per request (short TTL in-memory only, never logged/persisted), then `POST /repos/{owner}/{repo}/issues`. Alternative PAT rejected per exploration (manual rotation, broader blast radius). Alternative cached token rejected per user decision (simpler revocation semantics, cost is one extra App call per feedback at low volume).
- **Config: `FEEDBACK_GITHUB_APP_ID`, `FEEDBACK_GITHUB_PRIVATE_KEY` (PEM), `FEEDBACK_GITHUB_INSTALLATION_ID`, `FEEDBACK_GITHUB_REPO` (default `nyancol/secret-santa`).** Parsed in `src/config.ts`, fail-fast on malformed repo/ID when vars present; endpoint returns 503 `not_configured`-style code when unconfigured (same pattern as `auth_not_configured`). Prod/preprod values Arcane-managed, presence/shape only in logs.
- **Abuse control: per-user bucket (~5–10/min) keyed by session userId** via `@fastify/rate-limit` per-route preset (in addition to global), plus length caps and CSRF/same-origin reuse. Anonymous blocked at session gate, so no CAPTCHA. Alternative IP-keyed only rejected: shared NATs + logged-in identity is a better key.
- **Body mapping:** bug → `## Observed/Expected/Repro` + `### Reporter` (displayName, user id hash or id, app version, timestamp); idea → `## Problem/Done` + same reporter block; title prefixes `[bug]` / `[feat]`; labels `bug|enhancement` + `needs-discussion`. Matches `ISSUE_TEMPLATE` fields 1:1 so maintainer triage is unchanged.
- **Frontend: footer button + `<dialog>`-style panel in new `public/feedback.js`, wired via `SantaApp.api()`.** Rendered only after `initHeader()` confirms 200; hidden otherwise. All strings via `SantaI18n` (`feedback.*`); API codes translated locally. Alternative header placement rejected per user decision (footer, less chrome noise).
- **Failure path: immediate, no retry.** GitHub timeout (~5–8s) → 502/503 collapsed to `internal_error` with pino error log (redacted); validation/rate-limit map to existing codes. UI shows translated error + keeps draft in the dialog.
- **Observability:** pino log `feedback.issue_created {issueNumber, type}` without PII beyond displayName already in issue; no new OTEL metric (low volume); keep `/api/health` span drop.

## Risks / Trade-offs

- [App private key handling] → load from env/file path only, never log, restrict prod file perms; rotate via Arcane env update.
- [Spam from compromised session] → per-user limit + length caps + maintainer `needs-discussion` triage; no auto-close of issues.
- [GitHub latency blocks request] → short timeout + immediate error; user retries manually, no double-submit (disable submit while pending).
- [Template drift] → body builder reads fixed field list mirroring current `bug.yml`/`feature.yml`; template edits later need a spec delta.

## Migration Plan

Additive only: new endpoint + UI assets + env vars (unset = endpoint 503, footer still hidden-gated by config probe or generic error). No DB migration. Rollback = revert change; created GitHub issues remain (by design). Deploy preprod first, verify with one bug + one idea issue, then prod.

## Open Questions

- Exact per-user budget (5 vs 10/min) — default 5, tunable via env.
- Unconfigured-endpoint error code name (`feedback_not_configured` vs reuse `auth_not_configured` pattern) — decide at implement time.
