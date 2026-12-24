# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]

## [0.16.0] - 2026-12-24

### Added

- App-consistent SQLite snapshot endpoint for backups: `POST /api/v1/backup/snapshot` authenticated with a scoped hook token (`SNAPSHOT_HOOK_TOKEN`, delivered from OpenBao `secret/santa/prod/backup:hook_secret` via the optional entrypoint mapping — disabled/404 when unset, never logged) takes an online `db.backup()` snapshot to `/data/app-backup.db` through a temp file + fsync + atomic rename, runs `PRAGMA integrity_check` on the finished file and returns non-2xx on any failure so a pre-backup webhook fails closed (#66).
- Gift receipt confirmation: once an event is drawn, a recipient can confirm receipt of their own gift — locking their wishlist read-only (enforced server-side on all wishlist mutation paths) and showing a received badge to all members; optional appreciation message (editable/removable) and photos (jpg/png/webp, server-enforced count/size limits, member-gated serving; stored under a separate `GIFT_MEDIA_DIR`) visible to all event members, with revert that deletes message + photos and unlocks the wishlist. New migration `gift_receipts`/`gift_receipt_photos`, cleanup on event deletion, UI in the unified participant card with en/fr/ga strings (#67).
- `.agents/skills/ops-data` rewritten to match reality: no live backup exists yet (planned nightly 03:40 Europe/Paris, keepLast 10, marked planned-not-current), the webhook contract, playlist as an accepted out-of-scope exposure, and the quarantine-based restore runbook (stop, quarantine `app.db` + WAL/SHM, restore snapshot, integrity_check before start, verify `/api/health`) (#66).

### Fixed

- Dev: skip the `upgrade-insecure-requests` CSP directive over plain HTTP (#67).

## [0.15.0] - 2026-12-11

### Added

- The top-bar user icon now links to the user's PocketID profile page (`<issuer>/settings/account`, verified against the live IdP); real anchor with localized aria-label in en/fr/ga, keyboard-operable, themed affordances. Supersedes the phone-only "Signed in as X" tap popover on the avatar (#64).
- Production consumes its secrets from OpenBao: an AppRole-fetched overlay at container start (`docker/prod-entrypoint.mjs`, `secret/santa/prod/*` incl. the `pocketid/brique_user` service-user pair) with fail-closed boot, while the Arcane prod env keeps only structural values + the `BAO_ROLE_ID`/`BAO_SECRET_ID` bootstrap pair (#61/#62/#63).

### Fixed

- Event page: the viewer's own wishlist stays readable beside the Edit/Delete actions (#62).

## [0.14.0] - 2026-12-09

### Added

- Unified participant card on the event page: the read-only "Participants, listes & livraison" directory and the "Profil de livraison" / "Liste de souhaits" editors are now one container — each participant renders as a read-only sub-card, and the viewer's own sub-card hosts the shipping-address and wishlist edit forms inline (same handlers, validation and i18n; new `directory.you` key in en/fr/ga; PocketID avatars and the invite flow unchanged) (#59).
- Preprod secrets are fetched from OpenBao via GitHub Actions OIDC (#57): the deploy job mints an id-token, exchanges it at `auth/github` (role `santa-preprod`), and assembles `.env.preprod` from `secret/santa/preprod/*` — the `PREPROD_ENV` repo secret is retired.
- Dev secrets are fetched from OpenBao at launch and `.env.dev` is dropped (#58).

### Fixed

- Preprod secret fetch reads the PocketID fields from the nested `pocketid/client_u2m` path (matching the store layout) and reaches OpenBao by container name on the shared docker network — earlier preview deploys failed with `OpenBao did not provide OIDC_CLIENT_ID/SECRET` (#58).
- Vitest coverage is scoped to `src` so the coverage gate stays deterministic now that `public/` modules carry UI tests (#59).

## [0.13.0] - 2026-12-05

### Added

- PocketID profile pictures replace the generic initials avatars wherever user icons are shown (session header, roster, invite picker, giftee banner, participant directory). The OIDC `picture` claim is persisted as a cleaned `avatar_url` on every login (migration v6, provider stays the source of truth), exposed via `/api/auth/me`, the invite picker, roster, directory and my-giftee payloads, and rendered as an overlay on the existing avatar shells — falling back to the initials avatar when a user has no picture or the image fails to load.

### Fixed

- Participant directory wishlists: the v0.12.1 restyle rule `.dir-wishes li { display: flex }` overrode the user-agent `[hidden] { display: none }`, so wishlist rows past the 4-item preview stayed fully visible, the "+N de plus" expander still rendered, and clicking it had no visible effect. The stylesheet re-asserts hiding for `[hidden]` rows, and new UI tests cover the expander count and click behavior (#55).

## [0.12.1] - 2026-12-05

### Fixed

- Arch-review Pass 2/3 follow-ups:
- Knip triage (output now clean):
  - Removed dead code: `getApp` (guards), `TOP_HEADER_SIZE`/`TOP_HEADER_PLACEMENT` + `PlacementId`/`BannerFormat`/`AllowedBannerMime`/`AdMedia`/`AdLink`/`LibraryItem`/`SlotAssignment`/`BannerCreative` (shapes), `isOrganiser` (authz — `requireOrganiser` is the API), `httpError` factory (errors — siblings construct `HttpError` directly), stale `doPublish`/`listExclusions` barrel re-exports (events/routes), compat `AddressSuggestion` re-export (addresses/routes).
  - Removed the stale drizzle mirror in `db/schema.ts` (all tables except `users` + all row types): raw SQL in MIGRATIONS is the source of truth and the mirror had already rotted (e.g. missing v5 `sponsored_id`). `knip.json` sets `ignoreExportsUsedInFile` to encode the in-file-use policy.
  - Wired `buildMetricViews()` into the OTEL `NodeSDK` (`views:`): the HTTP attribute allowlist was defined but never applied, so high-cardinality attributes were exported unfiltered. Added the missing direct `@opentelemetry/sdk-metrics` dependency.
- Preprod scripts: replaced stale `santa` service name with `santa-app` (leftover from the 0.12.0 rename) in `exec` healthcheck (`lib-docker.sh`), failure log tails (`preprod-deploy.sh`), and `ps`/`logs` checks (`preprod-verify.sh`). In CI exec mode every probe failed with `no such service: santa`, so preprod health always timed out.
  - Mutual exclusion pairs are now written/deleted atomically (`sqlite.transaction()` in `src/events/exclusions.routes.ts`); shared pair helpers replace the duplicated POST/DELETE blocks.
  - `doPublish` no longer maps every transaction failure to 409: a lost publish race on a non-draft event still returns `already_drawn`, while a real DB failure on a still-draft event rethrows to a 500.
  - Ad-engagement tracking (`src/ads/serve.routes.ts`) returns 500 + logs on DB failure instead of masking it as `validation_error` (duplicate `view_token`s are still absorbed by `ON CONFLICT DO NOTHING`).
  - Removed a dead `readResponse` promise on the SMTP STARTTLS-upgraded socket (`void`ed promise left orphan listeners and an unhandled-rejection path on timeout).
  - Broke the `addresses/cache.ts` ↔ `addresses/routes.ts` import cycle: `AddressSuggestion` now lives in `cache.ts`, re-exported from `routes.ts`.
  - Deduplicated email validation: dev-login reuses `cleanEmail` from `src/auth/users.ts`.
  - Fixed `src/fastify.d.ts` type import path (`./email/mailer.js`).
- Deps: dropped unused `@opentelemetry/instrumentation-pino` / `instrumentation-runtime-node`, promoted `@opentelemetry/sdk-trace` (imported directly) to a direct dependency; added `knip.json` (`entry: src/index.ts`) so Knip no longer reports `public/` and `.opencode/skills` as dead code.

## [0.12.0] - 2026-12-05

### Added

- Footer shows the app version (`v0.12.0`-style) fetched from `GET /api/health` — the displayed version identifies the last deployment.
- Music toggle ring reordered to mute → normal → metal → mute, starting muted on fresh visits (opt-in audio), with toggle labels/statuses updated in en/fr/ga; no-metal-tracks edge case falls back cleanly.
- Sponsored pick: single global sponsored wishlist pick with one-click add; studio gains group banner vs sponsored sections and wishlist-add metrics.

### Fixed

- Prod/staging alias collision on the shared `caddy_public` network: the Compose service name is auto-registered as a DNS alias on every attached network, so preprod (`compose.preprod.yaml` reuses the base service key `santa`) also answered to `santa` and Caddy's prod upstream `santa:3000` round-robined prod and staging. After a staging preview redeploy, `santa.patates.club` could be served by the staging container — the OIDC login then carried `redirect_uri=https://santa-staging.patates.club/api/auth/callback` and logged prod users into staging. The service key is now `santa-app` (container names `santa` / `santa-staging` unchanged, so the Caddyfile and all proxy targets stay valid); proxy routing must target container names only, never the shared service alias.
- Music: `applyTheme` on init, stream swap on metal exit, dead `musicOff` key dropped.

## [0.11.0] - 2026-12-03

### Added

- Publish email notifications: organiser `POST /api/v1/events/:id/publish` (and `draw` alias) sends one email per addressable participant linking to the event page, summarised on the response as `notifications: { attempted, sent, skipped, failed }`. Addresses come from the OIDC provider (`email` claim persisted to `users.email`; dev-login synthesises `<name>@example.test`). Delivery is explicit per phase via `EMAIL_MODE`: `log` (dev default, never sends), `smtp` (testing/preprod/prod — real Resend SMTP, boot fails fast without `SMTP_HOST`), `auto` (send iff `SMTP_HOST` is set). Failures never fail the publish; outcomes are audited in `event_notifications`, readable organiser-only via `GET /api/v1/events/:id/notifications`. `GET /api/auth/me` now also returns the caller's `email`.
- Publish UI makes emails explicit: the create form notes participants are emailed on publish, the publish card states every participant receives an email, publishing asks for confirmation naming the recipient count, and success shows the email outcome summary (en/fr/ga).
- Advertiser "studio": sponsored prank banner feature with a blue-brick marketer role (My Events page studio entry, FR/EN/GA translations; `ADS_*`/`BRICK_*` deploy env).
- Music toggle v2: click-cycle toggle with autoplay and inline SVG icons, plus My Events "studio" entry translations/styles.
- Compact one-row phone header: user-initial avatar button between brand and Logout; tapping it reveals the display name.

### Fixed

- Hardcore "Secret Satan" metal theme now actually ships: inverted-pentagram sigil and self-hosted 'You Murderer'/Overpass fonts (previously missing assets).
- Feedback dialog locked after a successful send to prevent duplicate reports.
- Knight role matched against the PocketID technical group name.
- Ads fixes: blue-brick holder recognized as marketer without a take click; `ADS_*`/`BRICK_*` env passed into the container.

## [0.10.0] - 2026-11-30

### Added

- GitHub icon link in the footer (home + event pages) pointing to the project repo; accessible label localized in en/fr/ga.
- Santa click easter egg: clicking the Santa next to the logo plays one of two alternating "wiii" sounds and spins him a quick 360°.
- Christmas music ambiance: toggle (on by default, mutable) streaming a playlist from the persisted playlist directory (`~/Documents/santa-data/playlist` via compose mount); holding the button 2–3 s activates the "metal" playlist, which switches the UI to hardcore "Secret Satan" mode (red bleeding fonts, horned Santa logo, black inverted-pentagram background).

## [0.9.0] - 2026-11-29

### Added

- OIDC/PocketID session auth (`src/auth`: login, callback, `GET /api/auth/me`, session gate on `/api/v1/*`, dev-only stub login) with SQLite users store (`src/db`: drizzle + better-sqlite3, `__migrations`-tracked, additive-only).
- SQLite backup/restore runbook (`.agents/skills/ops-data`): nightly zerobyte snapshots of prod data, restores only on explicit order.
- Authenticated footer feedback dialog (Bug/Idea tabs) posting to GitHub issues via a GitHub App; idea field reads "Describe idea" in en/fr/ga.

## [0.1.0] - 2026-11-27

### Added

- Minimal hello-world Fastify API (`GET /`, `GET /api/health`) with OTEL telemetry (endpoint-gated, health-span filter).
- DevOps shape ported from `1001-restaurants`: mise, Dockerfile, compose prod/preprod (Caddy + telemetry networks), betterleaks hooks, self-hosted CI/SAST/release/preprod-preview workflows, openspec + opencode + firecrawl + stitch setup.
