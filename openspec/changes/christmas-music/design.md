# Design

## Context

See proposal.md (Why). Current state shaping the approach:

- Backend: Fastify 5 + TypeScript, static UI served from `public/` via `@fastify/static` (no bundler). Session gate in `src/app.ts` already forces 401 `{ error: "unauthorized" }` on all `/api/v1/*` — the playlist endpoints inherit it for free.
- Existing `public/sounds/` holds short SFX (`wiii-*.m4a`); full Christmas songs live outside the repo in the operator-managed host dir `~/Documents/santa-data/playlist` (prod machine), split into `normal/` and `metal/` subdirectories.
- CSP (`src/security.ts`) keeps `fontSrc 'self' data:` and no CDN — the hardcore 'You Murderer'/Overpass fonts must be self-hosted under `public/fonts/` like Gelasio/Lato, or fall back to system stacks with a CSS drip effect until the binaries land.
- Telemetry: OTEL SDK + OTLP/HTTP, dark when endpoint unset; drop `/api/health` spans; low-cardinality views.

## Goals / Non-Goals

**Goals:**

- Serve an operator-curated playlist without baking audio into git/Docker layers.
- Keep auth, error-shape, and telemetry conventions untouched (inherit, don't reinvent).
- Graceful degradation everywhere: empty dir, missing/empty `metal/` subdir, missing font binary.

**Non-Goals:**

- Playlist management UI (upload/delete/reorder) — operator drops files on the host.
- Per-user preferences persistence server-side (mute/metal state lives in `localStorage`).
- Gapless playback / crossfade / equalizer — plain sequential `<audio>` playback.

## Decisions

### 1. Endpoints: `GET /api/v1/playlist` + `GET /api/v1/playlist/stream/:id`

New `src/christmas/` module with `routes.ts` registered like the other domain modules. `PLAYLIST_DIR` env (default `/data/playlist`, falling back to `PLAYLIST_HOST_DIR` for non-compose runs) resolved once at startup; per-request directory read (or ≤30 s TTL cache — TBD at implementation) so operator file drops need no restart.

- Listing returns `{ tracks: [{ id, title, streamUrl, metalStreamUrl? }] }`; `title` derived from filename (strip extension, `_-` → spaces); entries pair `normal/<name>.<ext>` with `metal/<name>.<ext>` by basename (unpaired metal files are not listed).
- Stream handler maps `id` → filename via an in-memory allowlist built from the directory scan (never trusts raw paths), sets `Content-Type` from extension, supports `Range` → 206, `Accept-Ranges: bytes`. Unknown id → 404 `not_found`; malformed id → 422 `validation_error`; unreadable file → 500 `internal_error`.
- Alternative considered: serving the host dir via a second `@fastify/static` prefix. Rejected: no authz hook granularity per file, no listing JSON, no subdirectory-variant tagging logic.

### 2. Deploy: bind-mount the host playlist dir (spec-only)

- `compose.yaml`: add `${PLAYLIST_HOST_DIR:-~/Documents/santa-data/playlist}:/data/playlist:ro` volume + `PLAYLIST_DIR: "${PLAYLIST_DIR:-/data/playlist}"` env. Read-only (`:ro`) — the app never writes music.
- `.env.sample`: document `PLAYLIST_HOST_DIR` and `PLAYLIST_DIR`.
- Preprod: mount an empty/repo-adjacent dir (or leave unset → empty listing → toggle hidden), so preprod never depends on prod audio.
- Dockerfile: no audio copied; `.dockerignore` already excludes host data by construction (outside build context).
- Alternative considered: baking a CC-licensed sample track into `public/sounds/` as fallback. Rejected for this change (licensing + repo bloat); empty-state hides the toggle instead.

### 3. UI: header toggle + `<audio>` + click-cycle + `body.metal` theme

- Toggle button in `.site-header` (next to the brand, after it), `aria-pressed`, `aria-label`, 🔊/🔇 text swap. Starts muted with `preload="none"`: no audio is fetched or played until the user actively activates the toggle (audio autoplay policies would block it anyway).
- Click-cycle: each click (or `M` key) advances muted → normal → metal → muted. Metal state in `localStorage` (`santa-metal`), mute in `localStorage` (`santa-muted`); each toggle label advertises the next step in the ring, and leaving metal restores the standard theme.
- Hardcore theme: `body.metal` class overriding `:root` tokens with the Stitch `metal-satanic` system (source screens below): background `#0B0909`, surface `#161311`, surface-container `#221F1D`, primary/blood-red `#B91C1C`, crimson-glow `#DC2626`, dried-blood `#7F1D1D`, on-background `#E9E1DD`. Display face 'You Murderer' — deliberate owner override of the mockups' Nosifer — plus Overpass body, both self-hosted via `@font-face` (`public/fonts/youmurderer-400.woff2`, `overpass-400/700.woff2` expected; system fallback + `text-shadow` drip until they land — never a CDN, CSP `fontSrc 'self' data:`). Horned Santa logo (current `santa.png` artwork with two horns added, shipped as a derived asset, e.g. `public/satan.png`) with the wordmark swapped to `Secret Satan` (both FR/EN bundles); inverted-pentagram sigil ⛧ (U+26E7) as inline SVG in `public/ui-visuals/` style.
- Alternative considered: separate `metal.css` stylesheet swap. Rejected: a single `body.metal` override block in `styles.css` keeps token overrides reviewable in one place.

### 4. Required-assets manifest (operator checklist)

Tracks currently provided by the operator in `~/Documents/santa-data/playlist` (manifest lists the contract; exact set remains the operator's choice):

| File | Role |
| ---- | ---- |
| `normal/carol_of_the_bells.mp3` | Standard version (operator-provided) |
| `metal/carol_of_the_bells.mp3` | Same-basename metal counterpart for metal mode |
| `youmurderer-400.woff2`, `overpass-400.woff2`, `overpass-700.woff2` (→ `public/fonts/`) | 'You Murderer' display (owner override of mockup Nosifer) + Overpass body for the hardcore theme (NOT in playlist dir; ship with code like Gelasio/Lato once licensed — until then CSS fallback) |

Counterparts pair 1:1 by basename across the two subdirectories. A normal track without a `metal/` counterpart plays normal-only (from normal, the cycle falls back to muted instead of entering metal for that track).

### 5. Telemetry

One counter `santa.music.stream.start` (attributes: `variant`, `outcome`) + reuse of existing HTTP server metrics. No track names/user ids. Follows the existing low-cardinality views; zero code path change when OTLP is unset.

### Metal mockup sources (Stitch project `Secret Santa`, `projects/7496089910055259337`)

- Login (Metal / Satanic), desktop: `node_10477654290821199490` — https://stitch.google.com/projects/7496089910055259337?node-id=node_10477654290821199490
- Login (Metal / Satanic Mobile), phone: `node_13352625669374096107` — https://stitch.google.com/projects/7496089910055259337?node-id=node_13352625669374096107
- Participants, Wishlists & Shipping (Metal / Satanic), desktop: `node_12254174830269701206` — https://stitch.google.com/projects/7496089910055259337?node-id=node_12254174830269701206
- Participants, Wishlists & Shipping (Metal / Satanic Mobile), phone: `node_8829035802434987328` — https://stitch.google.com/projects/7496089910055259337?node-id=node_8829035802434987328

Alternate design system: `metal-satanic` (`design-systems/metal-satanic/tailwind.config.js` in the mockup HTML). Implementation keeps the existing no-CDN rule: Tailwind tokens are translated to plain CSS `:root` overrides; Google Fonts are replaced by self-hosted `@font-face` binaries.

## Risks / Trade-offs

- [Autoplay blocked before first gesture] → Mitigation: start muted-allowed attempt on load, resume on first `pointerdown`/`keydown` anywhere; toggle always reflects real state.
- [Host dir missing on a fresh deploy] → Mitigation: endpoint returns `{ tracks: [] }`, UI hides toggle; compose documents the mount; health check unaffected.
- [Large FLAC/WAV files streamed over slow links] → Mitigation: Range support lets the browser buffer progressively; operator guidance favors `.mp3`/`.m4a`/`.opus`.
- [Click-cycle vs. accessibility] → Mitigation: keyboard-accessible alternative (`M` key) advances the same cycle; each transition announced via `aria-live`.
- [Font licensing for 'You Murderer'/Overpass faces] → Mitigation: binaries ship only when licensed; CSS `text-shadow` drip fallback keeps the theme recognizable.

## Migration Plan

1. Merge spec → implement behind existing conventions (no migration, no config break: unset `PLAYLIST_DIR` = empty playlist = hidden toggle).
2. Deploy: operator keeps `~/Documents/santa-data/playlist/{normal,metal}` populated, sets `PLAYLIST_HOST_DIR` in prod env, recreates container.
3. Rollback: remove mount / unset var → feature silently disappears; `git revert` safe (additive-only).

## Open Questions

- None blocking the spec. Exact track list is the operator's call (Die Hard theme inclusion per #29 is a suggestion, not a requirement). Cache TTL for directory scans (per-request vs 30 s) is left to implementation within the stated bounds.
