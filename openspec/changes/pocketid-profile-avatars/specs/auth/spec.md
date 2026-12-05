# Spec Delta — auth

## ADDED Requirements

### Requirement: PocketID profile picture

The system SHALL persist the OIDC `picture` claim of a login to the nullable
`users.avatar_url` column, cleaned to an `http(s)` URL of at most 2048 characters
without a userinfo component (anything else, including a missing claim, stores/clears
`null`), so the provider stays
the source of truth: each login rewrites it. Users without a persisted picture SHALL
render with the current initials avatar.

#### Scenario: Picture persisted on login

- **WHEN** a user logs in and the ID token carries a `picture` claim of scheme
  `http`/`https`
- **THEN** `users.avatar_url` stores the cleaned URL and `GET /api/auth/me` returns it
  as `avatarUrl`.

#### Scenario: Missing or invalid claim clears the picture

- **WHEN** a user logs in again without a usable `picture` claim
- **THEN** `users.avatar_url` is cleared (`null`) and the UI falls back to initials.

#### Scenario: Dev login picture (dev only)

- **WHEN** `POST /api/auth/dev-login` is called with an optional `picture` property
- **THEN** a valid http(s) URL is persisted; calling it without `picture` leaves the
  stored value untouched.

## MODIFIED Requirements

### Requirement: Users persist in SQLite

The system SHALL persist users (`id`, `sub` unique, `displayName`, `avatarUrl`,
`createdAt`, `updatedAt`) in SQLite via the `__migrations`-tracked
`src/db/index.ts` migration chain. Domain tables append as new versions —
migrations MUST stay additive-only so `git revert` rollbacks replay safely.

#### Scenario: avatar_url migrates additively

- **WHEN** an existing database (versions 1–5 applied) runs migrations
- **THEN** version 6 adds the nullable `users.avatar_url` column without touching
  existing rows, and a fresh database boots with it in place.
