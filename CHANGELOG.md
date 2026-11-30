# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]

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
