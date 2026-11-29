# Proposal

## Why

Users hit bugs and have ideas while using the Santa webapp but have no in-app path to report them; filing a GitHub issue requires leaving the app and knowing the templates. An authenticated footer feedback flow that files a `bug` / `enhancement` issue lowers friction and routes structured reports into the existing `needs-discussion` triage.

## What Changes

- Footer gains a Feedback entry visible only when authenticated (`GET /api/auth/me` 200); anonymous users see no feedback UI.
- Feedback dialog with Bug/Idea toggle:
  - Bug → title + observed / expected / repro; Idea → title + problem / done.
  - Title max 140 chars; each body field max 1000 chars; client + server enforce (422 on violation).
- New additive endpoint `POST /api/v1/feedback` (session-required, same error shape `{error, details?}`):
  - Validates type + fields, applies per-user rate limit (~5–10/min), mints a GitHub App installation token per request, creates an issue in `nyancol/secret-santa` with `[bug]` / `[feat]` title prefix and template-mapped body plus reporter context (displayName, app version), returns the issue URL/number.
  - Failures surface immediately in the active locale (no queue/retry); 5xx collapse to `internal_error`, GitHub errors are not leaked.
- GitHub App auth for preprod and prod (App ID + private key + installation ID via env, Arcane-managed in prod); token minted per request, never stored.
- New `feedback.*` strings in `en`/`fr`/`ga` via `i18n.js`; API stays language-agnostic (stable codes only).

## Capabilities

### New Capabilities

- `user-feedback`: authenticated in-app feedback (footer entry, dialog, `POST /api/v1/feedback`, GitHub App issue creation from bug/feature templates, per-user rate limit and length caps, immediate localized result).

### Modified Capabilities

- `santa-ui-shell`: footer gains an authenticated-only Feedback entry sharing the existing session/header and same-origin `fetch` behavior.
- `santa-ui-i18n`: full UI coverage extends to new feedback strings in `en`/`fr`/`ga`; API contract stays language-agnostic.

## Impact

- Frontend: `public/index.html`, `public/event.html` (footer), new `public/feedback.js` (or equivalent), `public/i18n.js`, `public/styles.css`; CSP stays `scriptSrc 'self'`, same-origin `fetch` only.
- Backend: new `src/feedback/` routes + GitHub App client, `src/config.ts` (new env), `src/app.ts` registration, `src/security.ts` (per-route limit preset); additive `/api/v1/*` only.
- Config/ops: new `FEEDBACK_GITHUB_*` env vars (App ID, private key, installation ID, target repo default `nyancol/secret-santa`); prod/preprod via Arcane-managed env; `mise run check` + CI/SAST stay green; no DB migration.
