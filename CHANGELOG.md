# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]

### Added

- Publish email notifications: organiser `POST /api/v1/events/:id/publish` (and `draw` alias) sends one email per addressable participant linking to the event page, summarised on the response as `notifications: { attempted, sent, skipped, failed }`. Addresses come from the OIDC provider (`email` claim persisted to `users.email`; dev-login synthesises `<name>@example.test`). Delivery is explicit per phase via `EMAIL_MODE`: `log` (dev default, never sends), `smtp` (testing/preprod/prod — real Resend SMTP, boot fails fast without `SMTP_HOST`), `auto` (send iff `SMTP_HOST` is set). Failures never fail the publish; outcomes are audited in `event_notifications`, readable organiser-only via `GET /api/v1/events/:id/notifications`. `GET /api/auth/me` now also returns the caller's `email`.
- Publish UI makes emails explicit: the create form notes participants are emailed on publish, the publish card states every participant receives an email, publishing asks for confirmation naming the recipient count, and success shows the email outcome summary (en/fr/ga).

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
