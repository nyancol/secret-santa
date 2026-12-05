# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]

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
