# Spec Delta — santa-ui-events

## MODIFIED Requirements

### Requirement: Invite picker backed by user directory

The UI SHALL let the organiser search users and add participants while the event is in draft. Each candidate row SHALL show the candidate's PocketID profile picture (`avatarUrl`) inside the avatar when present, and the current initials avatar otherwise or whenever the image fails to load.

#### Scenario: Search and add

- **WHEN** the organiser types a query and `GET /api/v1/users?search=` returns matches
- **THEN** the UI lists candidates with an avatar and an add control posting `{ userId }` to `POST .../participants`.

#### Scenario: Roster reflects auto-joined organiser

- **WHEN** the detail loads for a just-created event
- **THEN** the roster already contains the organiser without any invite step.
