# Spec Delta: Santa UI Shell

## MODIFIED Requirements

### Requirement: Session display and OIDC login entrypoint

The UI SHALL show the current session state and offer OIDC login via full-page redirect. The footer SHALL additionally offer an authenticated-only Feedback entry that opens the feedback dialog.

#### Scenario: Anonymous visitor sees login

- **WHEN** `GET /api/auth/me` returns 401
- **THEN** the header shows a Login control linking to `GET /api/auth/login` (full-page navigation, not fetch).

#### Scenario: Authenticated user sees identity

- **WHEN** `GET /api/auth/me` returns 200 with `{ id, displayName }`
- **THEN** the header shows the displayName (or id fallback) and a Logout control.

#### Scenario: Authenticated user sees feedback entry

- **WHEN** `GET /api/auth/me` returns 200
- **THEN** the footer shows a Feedback control alongside the existing header identity and Logout control.

#### Scenario: Anonymous visitor sees no feedback entry

- **WHEN** `GET /api/auth/me` returns 401
- **THEN** the footer shows no Feedback control and the header shows the Login link.
