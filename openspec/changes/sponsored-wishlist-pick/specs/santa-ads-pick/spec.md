# Spec Delta — santa-ads-pick

## Purpose

Single global sponsored gift pick set by the marketer on the live campaign, readable by every participant and copyable into their own wishlist with one click.

## ADDED Requirements

### Requirement: Single global pick tied to active campaign

The system SHALL expose at most one live sponsored pick at a time, owned by the marketer and attached to the active campaign; saving a pick replaces the previous one, and closing the campaign hides the pick from display while keeping wishlist copies participants already made.

#### Scenario: Set pick replaces previous

- **WHEN** the marketer POSTs/PUTs a sponsored pick with label 1..300 and optional `https:` url while a campaign is active
- **THEN** the response is 201/200 and exactly one pick is listed by `GET /api/v1/sponsored-items`.

#### Scenario: No active campaign blocks write

- **WHEN** the marketer attempts to set a pick with no active campaign
- **THEN** the response is 409 `bad_state` and no pick is stored.

#### Scenario: Close campaign hides pick

- **WHEN** the active campaign is closed
- **THEN** `GET /api/v1/sponsored-items` returns an empty list and wishlist quick-add cards render hidden.

### Requirement: Marketer-only writes, member reads

The system SHALL allow only the marketer to create/update/delete the pick; any authenticated user SHALL be able to list the live pick.

#### Scenario: Non-marketer write forbidden

- **WHEN** a non-marketer POSTs `/api/v1/sponsored-items`
- **THEN** the response is 403 `forbidden`.

#### Scenario: Validation errors

- **WHEN** the payload has an empty/overlong label or a non-`https:` url
- **THEN** the response is 422 `validation_error` with `bad_label`/`bad_url` detail.

### Requirement: One-click copy into own wishlist

The system SHALL let an event member copy the live pick into their own event wishlist with a single POST; the copy is a normal wishlist item carrying `sponsored_id` provenance.

#### Scenario: One-click add succeeds

- **WHEN** a member POSTs `/api/v1/events/:id/wishlist/from-sponsored/:sponsoredId`
- **THEN** the response is 201 with the new wishlist item appended at the end and `sponsoredId` set.

#### Scenario: Unknown pick or outsider blocked

- **WHEN** the sponsored id is unknown or the caller is not an event member
- **THEN** the response is 404 for unknown pick or 403 for non-members and no wishlist item is created.
