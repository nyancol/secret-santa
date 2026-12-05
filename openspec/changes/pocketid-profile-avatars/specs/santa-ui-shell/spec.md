# Spec Delta — santa-ui-shell

## MODIFIED Requirements

### Requirement: Session display and OIDC login entrypoint

The UI SHALL show the current session state and offer OIDC login via full-page redirect. The session avatar SHALL show the user's PocketID profile picture (`avatarUrl` from `GET /api/auth/me`) when present, layered over the initial, and the initial otherwise or whenever the image fails to load.

#### Scenario: Anonymous visitor sees login

- **WHEN** `GET /api/auth/me` returns 401
- **THEN** the header shows a Login control linking to `GET /api/auth/login` (full-page navigation, not fetch).

#### Scenario: Authenticated user sees identity

- **WHEN** `GET /api/auth/me` returns 200 with `{ id, displayName, avatarUrl }`
- **THEN** the header shows the displayName (or id fallback), a Logout control, and the avatar carries the user's PocketID picture when they have one.

#### Scenario: Avatar falls back to the initial

- **WHEN** the user has no `avatarUrl` or their avatar image fails to load
- **THEN** the initial-letter avatar is shown instead — never a broken image.
