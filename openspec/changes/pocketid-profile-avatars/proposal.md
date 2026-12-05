# Proposal

## Why

Every user is currently shown as a generic letter-avatar (initials). PocketID — the OIDC
provider — already gives each account a profile picture and releases it as the `picture`
claim for the `profile` scope (a public URL on the PocketID host:
`{APP_URL}/api/users/{userId}/profile-picture.png`). The login flow already requests
`openid profile email groups`, so the claim arrives at no extra cost. Using it makes the
directory and invite pages instantly recognisable instead of a wall of identical initials.

## What Changes

- Login (OIDC callback) persists the cleaned `picture` claim to a new nullable
  `users.avatar_url` column (migration v6). PocketID stays the source of truth: each
  login rewrites it; a missing claim clears it. Only `http(s)` URLs up to 2048 chars are
  accepted; anything else stores `null`.
- `/api/auth/me`, `GET /api/v1/users` (invite picker), the event roster
  (`GET /api/v1/events/:id`) and the participant directory
  (`GET /api/v1/events/:id/participants`) each expose `avatarUrl`.
- The UI renders the PocketID picture inside the existing avatar shells (roster, invite
  picker, giftee banner, participant directory, session-header avatar) and falls back to
  the current initials avatar when a user has no picture or the image fails to load
  (404, offline, mixed content) — no broken-image icons, ever.
- Dev-only stub login accepts an optional `picture` so dev/preprod can exercise the
  avatar flow without a real PocketID.

## Capabilities

### Modified Capabilities

- `auth`: `users` gains a nullable `avatar_url` column; the OIDC callback persists the
  cleaned `picture` claim there (provider is source of truth, like `displayName`/`email`).
- `santa-events`: `GET /api/v1/users` also returns `avatarUrl` (still no `sub`, no emails);
  `my-giftee` also returns the giftee's `avatarUrl`.
- `santa-profiles`: the participant directory payload also carries `avatarUrl`.
- `santa-ui-shell`: the session-header avatar shows the user's PocketID picture.
- `santa-ui-events`: the invite picker renders each candidate's avatar picture.
- `santa-ui-participation`: the participant directory renders each member's avatar
  picture with initials fallback.

## Impact

- Backend: migration v6 (`ALTER TABLE users ADD COLUMN avatar_url TEXT` — additive only,
  replays safely), `src/db/schema.ts` mirror, `src/auth/users.ts`
  (`cleanPictureUrl` + `avatarUrl` option on the shared upsert), `src/auth/routes.ts`
  (picture claim), `src/auth/dev-routes.ts` (optional `picture`), `/api/auth/me`,
  `src/events/users.routes.ts`, `src/events/event-crud.routes.ts` (roster join),
  `src/events/draw.routes.ts` (my-giftee), `src/profiles/directory.routes.ts`.
- Frontend: `public/event/shared.js` (avatar helpers), `public/event/roster.js`,
  `public/event/draw.js`, `public/event/directory.js`, `public/app.js` (session avatar),
  `public/event.html` + `public/styles.css` (`.avatar-img` overlay styles).
- Docs: `CHANGELOG.md` Unreleased entry.
- Ops: additive only; no behavior change for users without a picture (identical UI).
  Rollback = revert; the new column is simply ignored by older code. No new endpoints, no
  telemetry changes. PocketID-side: none — the built-in claim policy already releases
  `picture` for the `profile` scope.
