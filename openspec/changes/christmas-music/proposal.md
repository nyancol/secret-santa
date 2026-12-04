# Proposal

## Why

Issue #29 (in French) asks the obvious: is it really a Secret Santa site without Christmas music? A small ambient-music feature — on by default, mutable, with an easter-egg metal mode — adds seasonal delight to the existing static UI without touching any domain behavior.

## What Changes

- A music toggle control in the UI shell (starts muted 🔇; the user actively clicks to start the music 🔊), controlling a Christmas playlist streamed from the backend.
- `GET /api/v1/playlist` (session-gated like all `/api/v1/*`) listing the tracks available in the host playlist directory, plus per-track streaming with HTTP Range support so `<audio>` seeking works.
- Each click on the toggle advances a mute-first cycle — muted → normal Christmas music → metal counterpart (`metal/`, same basename) with the hardcore "Secret Satan" theme (red bleeding display font, black background, inverted pentagram, renamed logo) → muted — starting muted with no autoplay until the user opts in.
- Deploy contract: the prod host playlist directory `~/Documents/santa-data/playlist` (with `normal/` and `metal/` subdirectories) is bind/volume-mounted into the container (e.g. `PLAYLIST_DIR`, default `/data/playlist`), documented in `compose.yaml` + `.env.sample`. No audio files are committed to the repo.
- Required-assets manifest: the exact normal + metal audio files the operator must place in the playlist directory (metal assets do not exist yet — listed explicitly, never synthesized by the implementation).

## Capabilities

### New Capabilities

- `christmas-music`: ambient Christmas playlist (toggle/mute, backend listing + range streaming from a mounted host directory, metal click-cycle easter egg, Secret Satan hardcore theme, required-assets manifest, compose/deploy contract).

### Modified Capabilities

- None. The existing `auth` session gate already covers all `/api/v1/*` routes (401 `{ error: "unauthorized" }`); the new playlist endpoint inherits it with no requirement change. No existing UI capability's requirements change — the toggle is additive chrome, specified entirely inside the new capability.

## Impact

- New API surface (additive, versioned): `GET /api/v1/playlist`, `GET /api/v1/playlist/stream/:name` (names TBD in design).
- New UI behavior in `public/` (toggle control, `<audio>` player, click-cycle, hardcore theme override) — additive, no existing controls change.
- Deploy config: `compose.yaml` (+ `compose.preprod.yaml` parity note), `.env.sample` (`PLAYLIST_DIR`), Dockerfile (no audio baked in).
- Telemetry: optional low-cardinality counter for track starts/errors (gated by existing OTEL dark-when-unset rule); no PII.
- Out of scope (explicit): committing audio files to git; autoplay-policy workarounds beyond a first user gesture; per-user volume persistence server-side; playlist upload/management UI; lyrics display.

## Notes

- Source issue #29 is written in French; spec artifacts stay in English per repo convention and quote/paraphrase the issue where needed.
- Spec-only change: no `src/` or `public/` code in this change.
