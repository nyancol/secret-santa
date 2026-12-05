# Tasks

## 1. Data model

- [x] 1.1 Add migration v6 (`ALTER TABLE users ADD COLUMN avatar_url TEXT`) in `src/db/index.ts`, mirror `avatarUrl` in `src/db/schema.ts`, and verify a fresh DB boots and an existing DB migrates (`vitest run tests/pocketid-avatars.test.ts`).

## 2. Login persistence

- [x] 2.1 Add `cleanPictureUrl` (http/https, ≤2048 chars, null otherwise) and the `avatarUrl` option on `findOrCreateUserBySub` in `src/auth/users.ts`; wire the OIDC `picture` claim in `src/auth/routes.ts` and the optional dev-login `picture` in `src/auth/dev-routes.ts`; expose `avatarUrl` on `/api/auth/me`; verify persist/leave/clear semantics.

## 3. API exposure

- [x] 3.1 Return `avatarUrl` from `GET /api/v1/users` (`src/events/users.routes.ts`), the roster in `GET /api/v1/events/:id` (`src/events/event-crud.routes.ts`), `GET /api/v1/events/:id/participants` (`src/profiles/directory.routes.ts`) and `GET .../my-giftee` (`src/events/draw.routes.ts`); verify with dev-login tests.

## 4. UI rendering

- [x] 4.1 Extend `avatarFor` in `public/event/shared.js` to layer a picture image on the initials shell with load-error fallback; use it in roster, invite picker (`roster.js`) and giftee banner (`draw.js`); render directory avatars (`directory.js`) with the picture overlay.
- [x] 4.2 Show the PocketID picture on the session-header avatar (`public/app.js`) with the same fallback; add `.avatar-img` overlay styles to `public/event.html` and `public/styles.css`.

## 5. Verification

- [x] 5.1 Run full `mise run check` (typecheck + lint + format:check + vitest coverage gates) green.
- [x] 5.2 Smoke-verify against a local dev server (`DEV_LOGIN`): `/api/auth/me`, invite picker, roster, directory and my-giftee all carry `avatarUrl` (users without a picture stay `null`) and the updated modules/styles are served; no headless browser on this host, so the visual overlay check rides on CI + preprod review.
