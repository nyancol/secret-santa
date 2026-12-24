# Spec Delta

## Purpose

Lets each event participant confirm they received their gift after the draw,
optionally attach an editable appreciation message and photos visible to all
event members, and revert the confirmation with full content cleanup.

## ADDED Requirements

### Requirement: Confirm gift receipt

The system SHALL let a participant confirm receipt of their own gift on a
`drawn` event via `POST /api/v1/events/:id/receipt`, creating at most one
receipt per `(event, user)` with `receivedAt`. Confirmation SHALL be rejected
before the draw and for non-members. Repeating confirmation SHALL be rejected
with 409.

#### Scenario: Confirm receipt after draw

- **WHEN** a participant POSTs `/api/v1/events/:id/receipt` on a `drawn` event
- **THEN** the response is 201 with the receipt (`receivedAt`, null message, empty photos) and `GET .../participants` includes it for that member.

#### Scenario: Pre-draw confirmation rejected

- **WHEN** a member POSTs `/api/v1/events/:id/receipt` while the event is `draft`
- **THEN** the response is 409 `{ error: "not_drawn" }` and no receipt is stored.

#### Scenario: Duplicate confirmation rejected

- **WHEN** a participant who already confirmed POSTs `/api/v1/events/:id/receipt` again
- **THEN** the response is 409 `{ error: "already_received" }` and the existing receipt is unchanged.

#### Scenario: Outsider cannot confirm

- **WHEN** a non-member POSTs `/api/v1/events/:id/receipt`
- **THEN** the response is 403 `{ error: "forbidden" }`.

#### Scenario: Unauthenticated confirmation rejected

- **WHEN** a client without a session POSTs `/api/v1/events/:id/receipt`
- **THEN** the response is 401 `{ error: "unauthorized" }`.

### Requirement: Revert gift receipt with content cleanup

The system SHALL let a participant revert their own receipt via
`DELETE /api/v1/events/:id/receipt`, deleting the receipt, its appreciation
message, and all its photo records and stored files, and unlocking the
wishlist. Reverting when no receipt exists SHALL return 404.

#### Scenario: Revert removes receipt and content

- **WHEN** a participant with a confirmed receipt, message, and photos DELETEs `/api/v1/events/:id/receipt`
- **THEN** the response is 200 `{ removed: true }`, the receipt and photo rows are deleted, the stored files are removed, the directory no longer lists a receipt for that member, and the wishlist is editable again.

#### Scenario: Revert without receipt

- **WHEN** a participant DELETEs `/api/v1/events/:id/receipt` when they have not confirmed
- **THEN** the response is 404 `{ error: "not_found" }`.

### Requirement: Appreciation message

The system SHALL let a participant set or update a plain-text appreciation
message on their own confirmed receipt via `PATCH /api/v1/events/:id/receipt`
(`{ message }`), capped at 500 characters; updating without a confirmed
receipt SHALL return 404. An empty or null message SHALL clear the message
while keeping the receipt.

#### Scenario: Write appreciation message

- **WHEN** a participant PATCHes `{ message: "Merci !" }` on their confirmed receipt
- **THEN** the response is 200 with `message: "Merci !"` and the directory returns that message for the member.

#### Scenario: Edit appreciation message later

- **WHEN** a participant PATCHes a different message on their confirmed receipt
- **THEN** the response is 200 and all members see the updated message in the directory.

#### Scenario: Clear appreciation message

- **WHEN** a participant PATCHes `{ message: "" }`
- **THEN** the response is 200 with `message: null` and the receipt stays confirmed.

#### Scenario: Message too long rejected

- **WHEN** a participant PATCHes a message longer than 500 characters
- **THEN** the response is 422 `{ error: "validation_error" }` and the stored message is unchanged.

#### Scenario: Message requires confirmed receipt

- **WHEN** a participant without a confirmed receipt PATCHes a message
- **THEN** the response is 404 `{ error: "not_found" }`.

### Requirement: Receipt photos upload and removal

The system SHALL let a participant upload photos to their own confirmed
receipt (`POST /api/v1/events/:id/receipt/photos`, multipart), up to 5 photos
per receipt, max 5 MB each, content-sniffed as JPEG, PNG, or WebP; rejections
SHALL be 422. Participants SHALL be able to remove any of their own receipt
photos later; adding or removing photos SHALL NOT change the receipt state.

#### Scenario: Upload receipt photo

- **WHEN** a participant with a confirmed receipt uploads a valid JPEG under 5 MB
- **THEN** the response is 201 with the photo reference and the directory lists the photo for that member's receipt.

#### Scenario: Upload before confirming rejected

- **WHEN** a participant without a confirmed receipt uploads a photo
- **THEN** the response is 404 `{ error: "not_found" }` and no file is stored.

#### Scenario: Invalid photo type or size rejected

- **WHEN** a participant uploads a non-image, or an image larger than 5 MB
- **THEN** the response is 422 `{ error: "validation_error" }` and no file is stored.

#### Scenario: Photo count limit enforced

- **WHEN** a participant already has 5 photos and uploads another
- **THEN** the response is 422 `{ error: "validation_error" }` and the existing 5 photos are unchanged.

#### Scenario: Remove receipt photo

- **WHEN** a participant DELETEs one of their own receipt photo refs via `/api/v1/events/:id/receipt/photos/:photoId`
- **THEN** the response is 200 `{ removed: true }`, the row and stored file are deleted, and the receipt stays confirmed.

#### Scenario: Remove unknown or foreign photo

- **WHEN** a caller DELETEs a photo that does not exist or belongs to another participant's receipt
- **THEN** the response is 404 `{ error: "not_found" }` (403 for another participant's photo) and the photo is unchanged.

### Requirement: Receipt visibility to all event members

The system SHALL include every participant's receipt (`receivedAt`, `message`,
ordered photo refs) in the participant directory `GET /api/v1/events/:id/participants`
for all event members (organiser included), and SHALL serve receipt photos
only to authenticated event members. Receipts SHALL NOT expose or alter giver
or recipient assignment data.

#### Scenario: All members see receipts in directory

- **WHEN** any event member GETs `/api/v1/events/:id/participants` after someone confirms
- **THEN** the response includes each participant's receipt with message and photo refs, and still contains no `giver` or `giftee` fields.

#### Scenario: Member views receipt photo

- **WHEN** an event member GETs a receipt photo URL
- **THEN** the response is 200 with the image bytes, `X-Content-Type-Options: nosniff`, and `Content-Disposition: inline`.

#### Scenario: Outsider blocked from receipt photo

- **WHEN** a non-member (or unauthenticated caller) GETs a receipt photo URL
- **THEN** the response is 403 (or 401 unauthenticated) and no image bytes are returned.

### Requirement: Receipt cleanup on event deletion

The system SHALL delete gift receipts, receipt photo rows, and stored receipt
photo files when an event is deleted.

#### Scenario: Event deletion removes receipt data

- **WHEN** the organiser deletes an event that has confirmed receipts with photos
- **THEN** all receipt rows, photo rows, and stored photo files for that event are removed.
