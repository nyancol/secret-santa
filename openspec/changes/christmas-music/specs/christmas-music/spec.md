# Spec Delta

## Purpose

Provides ambient Christmas music in the Secret Santa UI: a session-gated playlist streamed from an operator-managed host directory, an always-available mute toggle, and a metal easter egg with a hardcore theme variant.

## ADDED Requirements

### Requirement: Music toggle starting muted

The UI SHALL show a music toggle control (🔇 when muted, 🔊 when sound is on) and SHALL start muted on every page load; audio SHALL only load and play after the user actively activates the toggle.

#### Scenario: Default state is muted

- **WHEN** a user loads any page of the app
- **THEN** the toggle shows 🔇 and no audio is fetched or played until activation.

#### Scenario: User opts in

- **WHEN** the user activates the toggle
- **THEN** normal Christmas music loads and plays (🔊); a second activation switches to metal mode, and a third activation mutes again (🔇) without losing the track position.

### Requirement: Playlist listing endpoint

The system SHALL expose `GET /api/v1/playlist` returning the list of available tracks (`{ tracks: [{ id, title, streamUrl, metalStreamUrl? }] }`) for the authenticated session.

#### Scenario: Authenticated listing

- **WHEN** an authenticated client calls `GET /api/v1/playlist`
- **THEN** the response is 200 with one entry per playable audio file in `normal/`, each exposing its stream URL plus `metalStreamUrl` when a same-basename counterpart exists in `metal/`.

#### Scenario: Unauthenticated listing

- **WHEN** an unauthenticated client calls `GET /api/v1/playlist`
- **THEN** the response is 401 `{ error: "unauthorized" }`, consistent with the existing `/api/v1/*` session gate.

#### Scenario: Empty playlist directory

- **WHEN** the playlist directory is missing or contains no playable audio file
- **THEN** the response is 200 with `{ tracks: [] }` and the UI hides the toggle (no dead control).

### Requirement: Track streaming with range support

The system SHALL stream individual tracks at `GET /api/v1/playlist/stream/:id` with `Accept-Ranges` and HTTP 206 partial-content support so the browser `<audio>` element can seek, and SHALL return 404 `{ error: "not_found" }` for unknown ids and 422 `{ error: "validation_error" }` for malformed ids.

#### Scenario: Full stream

- **WHEN** an authenticated client requests a known track id without a Range header
- **THEN** the response is 200 with the correct audio content type and the file bytes.

#### Scenario: Seek (range request)

- **WHEN** the client sends `Range: bytes=<offset>-`
- **THEN** the response is 206 with the matching `Content-Range` and only the requested bytes.

#### Scenario: Unknown track

- **WHEN** the client requests an id with no matching file
- **THEN** the response is 404 `{ error: "not_found" }`.

### Requirement: Playlist directory contract

Playable tracks SHALL be read at runtime from the `normal/` (standard Christmas playlist) and `metal/` (same-basename metal counterparts) subdirectories of a single directory: `PLAYLIST_DIR` when set (default `/data/playlist`), otherwise `PLAYLIST_HOST_DIR` (dev/preprod checkouts running outside compose), mounted from the prod host path `~/Documents/santa-data/playlist` via compose. Only allowlisted audio extensions (`.mp3`, `.m4a`, `.ogg`, `.wav`, `.opus`) SHALL be listed or streamed.

#### Scenario: Operator adds a song

- **WHEN** the operator places a new allowlisted audio file in the host `normal/` or `metal/` subdirectory
- **THEN** it appears in `GET /api/v1/playlist` without a redeploy or restart (directory read per request or short-TTL cache).

### Requirement: Stream id safety

Stream ids SHALL be server-mapped to files inside the playlist directory; no client-supplied id SHALL cause a file outside it to be read.

#### Scenario: Traversal attempt

- **WHEN** a client requests a stream id containing path separators or `..`
- **THEN** the response is 422 `{ error: "validation_error" }` and no file outside the playlist directory is read.

### Requirement: Metal counterpart pairing

Each track `normal/<name>.<ext>` with a same-basename counterpart `metal/<name>.<ext>` SHALL be listed as one paired entry; switching into metal mode SHALL keep the current track and position, swapping only the stream URL.

#### Scenario: Paired counterparts

- **WHEN** `normal/carol_of_the_bells.mp3` and `metal/carol_of_the_bells.mp3` both exist
- **THEN** the listing pairs them under one track id with a normal and a metal stream URL, and metal mode swaps the URL without restarting playback.

#### Scenario: Metal counterpart missing

- **WHEN** a normal track has no same-basename file in `metal/`
- **THEN** the track still plays normally and the metal step is skipped for that track (from normal, the cycle falls back to muted instead of entering metal).

### Requirement: Click-cycle metal easter egg

Each click on the toggle SHALL advance a mute-first cycle — muted → normal → metal → muted. The metal step SHALL switch playback to the metal counterpart (when the current track has one) and switch the UI into hardcore mode; the next click SHALL exit metal mode, restore the standard theme, and land in muted.

#### Scenario: Activating metal mode

- **WHEN** the user clicks the toggle while normal music is playing
- **THEN** playback switches to metal variants and the hardcore theme applies.

#### Scenario: Click in muted mode

- **WHEN** the user clicks the toggle while muted
- **THEN** normal Christmas music starts playing and the standard theme stays.

#### Scenario: Exiting metal mode

- **WHEN** the user clicks the toggle while metal mode is active
- **THEN** playback stops, the standard theme is restored, and the toggle sits in muted.

### Requirement: Hardcore Secret Satan theme

While metal mode is active, the UI SHALL render the hardcore variant from the Stitch `metal-satanic` mockups: background `#0B0909`, blood-red `#B91C1C` accents, horned-Santa logo with "Secret Satan" wordmark, and inverted-pentagram sigil (⛧), with all existing controls remaining functional.

#### Scenario: Hardcore rendering

- **WHEN** metal mode is active
- **THEN** the page background is `#0B0909`, headings use the 'You Murderer' display face in blood-red `#B91C1C`, the logo shows the horned Santa artwork with the wordmark "Secret Satan", and the inverted-pentagram sigil (⛧) is shown.

#### Scenario: Leaving metal mode

- **WHEN** the user exits metal mode
- **THEN** the standard Deep Evergreen theme (DESIGN.md tokens) is fully restored.

### Requirement: Hardcore display face

Headings in metal mode SHALL use the 'You Murderer' display face with an Overpass body, both self-hosted under `public/fonts/` (never a CDN, per the CSP `fontSrc 'self' data:` constraint) — a deliberate owner deviation from the mockups' Nosifer.

#### Scenario: Hardcore typography

- **WHEN** metal mode is active and the font binaries are installed
- **THEN** headings render in 'You Murderer' and body text in Overpass.

#### Scenario: Font binary missing

- **WHEN** metal mode is active but a font binary has not shipped yet
- **THEN** the UI falls back to a system stack with a CSS `text-shadow` drip effect and stays fully usable.

### Requirement: Required audio assets manifest

The change SHALL document the exact audio files the operator must provide in `~/Documents/santa-data/playlist/normal/` and `~/Documents/santa-data/playlist/metal/`, including the normal and metal tracks per subdirectory; missing files SHALL degrade gracefully (omitted from the listing) rather than fail the endpoint.

#### Scenario: Manifest coverage

- **WHEN** the operator reads the shipped manifest (design.md appendix)
- **THEN** every streamable track id referenced by the UI maps to its concrete `normal/` filename plus the `metal/` counterpart filename when paired.

### Requirement: Music telemetry

The system SHALL count playlist listing requests and streaming errors with low-cardinality OTEL metrics (no track titles, user ids, or PII in attributes), dark when no OTLP endpoint is configured per the existing telemetry rule.

#### Scenario: Telemetry dark by default

- **WHEN** `OTEL_EXPORTER_OTLP_ENDPOINT` is unset
- **THEN** no music telemetry is exported and playback is unaffected.
