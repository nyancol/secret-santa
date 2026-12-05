# Spec Delta — santa-events

## MODIFIED Requirements

### Requirement: User directory for invites

The system SHALL expose `GET /api/v1/users?search=` listing users who have
logged in at least once (local `users` table) with `id`, `displayName` and
`avatarUrl` only;
authenticated users only, case-insensitive substring match on `displayName`,
empty search returns recent users, capped at 50.

#### Scenario: Search logged-in users

- **WHEN** an authenticated user GETs `/api/v1/users?search=ali`
- **THEN** the response is 200 with matching users including `avatarUrl` (still no
  `sub`, no emails).

#### Scenario: Unauthenticated directory blocked

- **WHEN** a client without a session GETs `/api/v1/users`
- **THEN** the response is 401.

### Requirement: Per-user giftee reveal

The system SHALL expose `GET /api/v1/events/:id/my-giftee` returning only the
caller's own giftee (after the draw), including the giftee's `avatarUrl`
(nullable, their PocketID profile picture); no endpoint SHALL list all assignments,
and a failure SHALL be represented by the `not_drawn` error.

#### Scenario: Participant sees own giftee

- **WHEN** a participant calls `my-giftee` on a `drawn` event
- **THEN** the response is 200 with only their giftee's id, display name, `avatarUrl`,
  and event id.

#### Scenario: Organiser is blind

- **WHEN** the organiser calls `my-giftee`
- **THEN** the response is 200 with only the organiser's own giftee (if participating),
  never the full assignment list, and no other endpoint exposes assignments.

#### Scenario: Pre-draw giftee hidden

- **WHEN** a participant calls `my-giftee` while status is `draft`
- **THEN** the response is 404 `{ error: "not_drawn" }`.

#### Scenario: Outsider cannot reveal

- **WHEN** a non-member calls `my-giftee`
- **THEN** the response is 403.
