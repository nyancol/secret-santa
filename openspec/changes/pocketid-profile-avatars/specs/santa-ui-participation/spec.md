# Spec Delta — santa-ui-participation

## MODIFIED Requirements

### Requirement: Participant directory without assignments

The UI SHALL render the participant directory from `GET .../participants` showing profiles and wishlists only. Each member card SHALL show the member's PocketID profile picture (`avatarUrl`) inside the avatar when present, and the current initials avatar otherwise or whenever the image fails to load.

#### Scenario: Directory loads

- **WHEN** a member opens the directory section of an event
- **THEN** the UI shows each participant's displayName, profile fields, and ordered wishlist items, with the participant's PocketID picture on the avatar when they have one.

#### Scenario: No assignment data rendered

- **WHEN** the directory is displayed
- **THEN** no giver/recipient assignment mapping appears anywhere in the view (the endpoint returns none and the UI requests no assignment resource).

#### Scenario: Avatar falls back to initials

- **WHEN** a member has no `avatarUrl` or their avatar image fails to load
- **THEN** the initials avatar is shown instead — never a broken image.
