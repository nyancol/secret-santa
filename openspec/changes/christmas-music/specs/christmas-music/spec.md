# Spec Delta

## Purpose

Provides ambient Christmas music in the Secret Santa UI: a session-gated playlist streamed from an operator-managed host directory, an always-available mute toggle, and a metal easter egg with a hardcore theme variant.

## ADDED Requirements

### Requirement: Music toggle with sound on by default

The UI SHALL show a music toggle control (🔊 when sound is on, 🔇 when muted) and SHALL start in the on state.

#### Scenario: Default state is on

- **WHEN** a user loads any page of the app
- **THEN** the toggle shows 🔊 and the playlist begins from the first user gesture allowed by the browser autoplay policy.

#### Scenario: Mute and unmute

- **WHEN** the user activates the toggle with a short press
- **THEN** playback pauses (🔇) or resumes (🔊) without losing the current track position.

### Requirement: Playlist listing endpoint

The system SHALL expose `GET /api/v1/playlist` returning the list of available tracks (`{ tracks: [{ id, title, variant: "normal" | "metal", url }] }`) for the authenticated session.

#### Scenario: Authenticated listing

- **WHEN** an authenticated client calls `GET /api/v1/playlist`
- **THEN** the response is 200 with one entry per playable audio file found in the `normal/` and `metal/` subdirectories, each tagged with its subdirectory-derived variant.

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

Playable tracks SHALL be read at runtime from the `normal/` (standard Christmas playlist) and `metal/` (independent metal playlist) subdirectories of a single directory configured by `PLAYLIST_DIR` (default `/data/playlist`), mounted from the prod host path `~/Documents/santa-data/playlist` via compose. Only allowlisted audio extensions (`.mp3`, `.m4a`, `.ogg`, `.wav`, `.opus`) SHALL be listed or streamed.

#### Scenario: Operator adds a song

- **WHEN** the operator places a new allowlisted audio file in the host `normal/` or `metal/` subdirectory
- **THEN** it appears in `GET /api/v1/playlist` without a redeploy or restart (directory read per request or short-TTL cache).

### Requirement: Stream id safety

Stream ids SHALL be server-mapped to files inside the playlist directory; no client-supplied id SHALL cause a file outside it to be read.

#### Scenario: Traversal attempt

- **WHEN** a client requests a stream id containing path separators or `..`
- **THEN** the response is 422 `{ error: "validation_error" }` and no file outside the playlist directory is read.

### Requirement: Independent metal playlist

The `metal/` subdirectory SHALL be treated as an independent playlist: each track entry carries its subdirectory-derived `variant` (`"normal"` or `"metal"` with its own stream URL), and switching into metal mode starts playback from the metal playlist (same track index when the metal playlist is long enough, otherwise its first track).

#### Scenario: Independent metal tracks

- **WHEN** `normal/` holds standard songs and `metal/` holds metal versions (e.g. two "Carol of the Bells" recordings, one Trans-Siberian Orchestra)
- **THEN** the listing exposes the normal tracks with `variant: "normal"` and the metal tracks with `variant: "metal"` as separate entries, and metal mode plays the metal entries.

#### Scenario: Metal playlist missing or empty

- **WHEN** the `metal/` subdirectory is missing or contains no playable audio file
- **THEN** all listed tracks are `variant: "normal"` and the long-press easter egg is a no-op (toggle stays in normal mode).

### Requirement: Long-press metal easter egg

Holding the toggle pressed for 2–3 seconds SHALL switch playback to the metal variants (when available) and switch the UI into hardcore mode; a subsequent short press SHALL return to normal mode.

#### Scenario: Activating metal mode

- **WHEN** the user holds the toggle for at least 2 seconds
- **THEN** playback switches to metal variants and the hardcore theme applies.

#### Scenario: Short press stays normal

- **WHEN** the user presses the toggle for less than 2 seconds
- **THEN** only mute/unmute happens and the theme does not change.

### Requirement: Hardcore Secret Satan theme

While metal mode is active, the UI SHALL render the hardcore variant: display font in red with a bleeding effect (e.g. self-hosted "You Murderer"-style face — never a CDN, per the CSP `fontSrc 'self' data:` constraint), the logo text changed to "Secret Satan", an all-black background with an inverted pentagram motif, with all existing controls remaining functional.

#### Scenario: Hardcore rendering

- **WHEN** metal mode is active
- **THEN** the page background is black, headings use the red bleeding display font, the logo reads "Secret Satan", and an inverted pentagram is shown.

#### Scenario: Leaving metal mode

- **WHEN** the user exits metal mode
- **THEN** the standard Deep Evergreen theme (DESIGN.md tokens) is fully restored.

### Requirement: Required audio assets manifest

The change SHALL document the exact audio files the operator must provide in `~/Documents/santa-data/playlist/normal/` and `~/Documents/santa-data/playlist/metal/`, including the normal and metal tracks per subdirectory; missing files SHALL degrade gracefully (omitted from the listing) rather than fail the endpoint.

#### Scenario: Manifest coverage

- **WHEN** the operator reads the shipped manifest (design.md appendix)
- **THEN** every streamable track id referenced by the UI maps to a concrete filename, with metal counterparts explicitly marked as not-yet-provided where applicable.

### Requirement: Music telemetry

The system SHALL count playlist listing requests and streaming errors with low-cardinality OTEL metrics (no track titles, user ids, or PII in attributes), dark when no OTLP endpoint is configured per the existing telemetry rule.

#### Scenario: Telemetry dark by default

- **WHEN** `OTEL_EXPORTER_OTLP_ENDPOINT` is unset
- **THEN** no music telemetry is exported and playback is unaffected.
