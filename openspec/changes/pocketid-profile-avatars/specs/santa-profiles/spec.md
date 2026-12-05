# Spec Delta — santa-profiles

## MODIFIED Requirements

### Requirement: Participant directory

The system SHALL let the organiser and participants list all participants of
an event with each member's display name, avatar URL (`avatarUrl`, nullable — the
member's PocketID profile picture), shipping info, and wishlist;
outsiders SHALL be denied.

#### Scenario: Member browses directory

- **WHEN** a participant GETs `/api/v1/events/:id/participants`
- **THEN** the response is 200 with every participant's profile and wishlist, each
  member including `avatarUrl`.

#### Scenario: Outsider directory blocked

- **WHEN** a non-member GETs the participant list
- **THEN** the response is 403.
