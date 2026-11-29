# Tasks

## 1. Backend config + GitHub App client

- [x] 1.1 Add `FEEDBACK_GITHUB_*` parsing to `src/config.ts` (app ID, PEM, installation ID, repo default `nyancol/secret-santa`) with fail-fast validation and verify `mise run check` typecheck passes with vars unset and set.
- [x] 1.2 Implement `src/feedback/github-app.ts` mint-per-request token + `POST /repos/{repo}/issues` with 5–8s timeout, redacted logging, and verify unit tests cover JWT mint failure, GitHub 4xx/5xx mapping, and no secret leak in errors.
- [x] 1.3 Add `POST /api/v1/feedback` route (session-gated, per-user ~5/min limit preset, title ≤140 / fields ≤1000 → 422, template-mapped body + labels, `201 {number,url}`) with route tests and verify `vitest run src/feedback` passes including 401/422/503 paths.

## 2. Frontend footer feedback

- [x] 2.1 Add footer Feedback entry + dialog (`public/feedback.js`, wired via `SantaApp.api()`, auth-gated, Bug/Idea toggle, inline length validation, double-submit guard) and verify manual flow on dev (authenticated sees entry, anonymous does not; dialog opens/closes via keyboard).
- [x] 2.2 Add `feedback.*` strings to `public/i18n.js` for en/fr/ga (toggle, labels, validation, success with link, immediate error) and verify locale switch renders fr + ga without fallback gaps.
- [x] 2.3 Add footer styles to `public/styles.css` (CSP-safe, no external assets) and verify mobile + desktop rendering on `/` and `/event.html`.

## 3. Integration + docs

- [x] 3.1 Wire `src/app.ts` registration + `src/security.ts` per-route limit preset and verify `mise run check` (typecheck + lint + format:check + vitest with coverage 85/70/80/80) passes.
- [x] 3.2 Document new env vars in `.env.sample` and verify docs match `src/config.ts` parsing (names, defaults, preprod/prod Arcane-managed note).
- [x] 3.3 End-to-end verify on preprod build: one Bug + one Idea submission each creates a correctly labeled issue with reporter context, and GitHub-down shows immediate localized error with draft preserved.

## Workflow follow-up

- Archive the change only after human merge per `.agents/SPEC_GATED_WORKFLOW.md`; ensure deltas are synced to `openspec/specs/` before moving to `changes/archive/`.
