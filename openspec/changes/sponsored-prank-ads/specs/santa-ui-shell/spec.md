# Spec Delta

## MODIFIED Requirements

### Requirement: Session display and OIDC login entrypoint
The UI SHALL show the session as an avatar button with the user's initial (aria-label/title carry the full name); clicking it toggles the full username. Knights additionally see a Marketing button linking to `/advertiser.html`, placed left of the user details and next to logout. Login remains a full-page OIDC redirect.

#### Scenario: Anonymous visitor sees login
- **WHEN** `GET /api/auth/me` returns 401
- **THEN** the header shows a Login control linking to `GET /api/auth/login` (full-page navigation, not fetch).

#### Scenario: Authenticated user sees identity
- **WHEN** `GET /api/auth/me` returns 200 with `{ id, displayName }`
- **THEN** the header shows the avatar initial (displayName or id fallback) with the full name toggleable, and a Logout control.

#### Scenario: Avatar toggles username
- **WHEN** a logged-in user clicks their avatar initial
- **THEN** the full username appears, and a second click hides it again.

#### Scenario: Knight sees Marketing
- **WHEN** a knight loads any page
- **THEN** a Marketing button links them to the marketing studio; non-knights see none.
