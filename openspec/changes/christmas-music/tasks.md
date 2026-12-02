# Tasks

## 1. Backend playlist module

- [ ] 1.1 Add `src/christmas/` module with `GET /api/v1/playlist` (scan of `normal/` + `metal/` subdirs, allowlist extensions, same-basename counterpart pairing, `{ tracks: [] }` on missing/empty dir) and verify with a vitest suite covering listing, pairing, empty dir, and non-audio exclusion.
- [ ] 1.2 Add `GET /api/v1/playlist/stream/:id` with server-mapped ids, `Accept-Ranges`/206 partial content, correct content types, and verify with tests for full stream, range seek, unknown id (404 `not_found`), and traversal id (422 `validation_error`).
- [ ] 1.3 Register the routes in `src/app.ts` behind the existing `/api/v1/*` session gate (no new auth code) and verify unauthenticated calls return 401 `{ error: "unauthorized" }` plus `mise run check` passes.

## 2. UI player and toggle

- [ ] 2.1 Add the header music toggle next to the brand (starts muted 🔇, `aria-pressed`, hidden when playlist is empty) with sequential `<audio>` playback loading only on first user activation (`preload="none"`), and verify manually in a logged-in browser session plus `mise run check`.
- [ ] 2.2 Add long-press detection (~2 s with progress indication, keyboard-accessible alternative, `localStorage` persistence for mute/metal state) switching between the normal and metal stream URLs of the current track, and verify short-press mutes while long-press switches counterpart without losing track position.

## 3. Hardcore Secret Satan theme

- [x] 3.1 Add the `body.metal` theme override block in `public/styles.css` (`metal-satanic` tokens: bg `#0B0909`, blood-red `#B91C1C`, 'You Murderer'/Overpass `@font-face` stubs under `public/fonts/` + `text-shadow` fallback, inverted pentagram sigil ⛧, horned Santa logo asset with "Secret Satan" wordmark in FR/EN) and verify visually against the Stitch metal mockups in both languages plus `mise run check`. — Done in fix PR: bundled `youmurderer-400.woff2` + `overpass-400/700.woff2` in `public/fonts/` (see `public/fonts/README.md` for licensing) and shipped the inverted-pentagram sigil (`public/ui-visuals/inverted-pentagram.svg`, metal-only backdrop via `music.js`).
- [ ] 3.2 Verify exiting metal mode fully restores DESIGN.md Deep Evergreen tokens with no leftover overrides, and all existing controls remain functional in both themes.

## 4. Deploy contract and docs

- [ ] 4.1 Add the read-only playlist volume (`${PLAYLIST_HOST_DIR:-~/Documents/santa-data/playlist}:/data/playlist:ro`) and `PLAYLIST_DIR` env to `compose.yaml`, document both in `.env.sample`, and verify `docker compose config` renders with and without the vars set.
- [ ] 4.2 Ship the required-assets manifest (operator checklist: `normal/` + `metal/` subdirectory layout, font binary licensing note) alongside the change docs and verify every streamable id in the UI maps to a manifest filename.

## 5. Integration verification

- [ ] 5.1 Run full `mise run check` (typecheck + lint + format:check + vitest incl. coverage thresholds) and confirm CI (`ci.yml`) + `sast.yml` expectations are met on the implementation branch.

## Workflow follow-up

- Archive the change after human merge (`openspec-archive-change`), ensuring deltas are synced to `openspec/specs/`.
