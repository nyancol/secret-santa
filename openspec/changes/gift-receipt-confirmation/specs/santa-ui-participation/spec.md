# Spec Delta

## MODIFIED Requirements

### Requirement: Own wishlist CRUD

The UI SHALL list, add, edit, and delete the caller's own wishlist items for
the event. While the caller has confirmed gift receipt, the wishlist SHALL be
rendered read-only (visually muted/greyed) with add, edit, delete, reorder,
and sponsored-pick add controls disabled.

#### Scenario: Add item

- **WHEN** the user submits a label (plus optional url, priceHint, priority)
- **THEN** the UI POSTs to `.../wishlist` and appends the returned item on 201.

#### Scenario: Edit item

- **WHEN** the user edits an item and PATCH succeeds
- **THEN** the UI shows the updated values.

#### Scenario: Delete item

- **WHEN** the user deletes an item and DELETE succeeds
- **THEN** the UI removes it from the list.

#### Scenario: Wishlist read-only after receipt

- **WHEN** the caller's directory entry shows a confirmed receipt
- **THEN** their wishlist renders muted without add/edit/delete/reorder/sponsored-add controls, and attempts to mutate via API show the locked error.

#### Scenario: Wishlist editable again after revert

- **WHEN** the caller reverts their receipt
- **THEN** the wishlist controls are re-enabled and subsequent edits succeed.

### Requirement: Wishlist reorder

The UI SHALL let the user reorder their own wishlist via the `position` field
unless their receipt is confirmed.

#### Scenario: Move item

- **WHEN** the user moves an item to a new position and PATCH `position` succeeds
- **THEN** the UI renders the new order returned by the list endpoint.

#### Scenario: Reorder disabled when received

- **WHEN** the caller has confirmed gift receipt
- **THEN** reorder controls are disabled and no reorder request is issued.

### Requirement: Participant directory without assignments

The UI SHALL render the participant directory from `GET .../participants`
showing profiles, wishlists, and gift receipts (received badge, appreciation
message, photo gallery) only, never assignments.

#### Scenario: Directory loads

- **WHEN** a member opens the directory section of an event
- **THEN** the UI shows each participant's displayName, profile fields, ordered wishlist items, and any confirmed receipt content.

#### Scenario: No assignment data rendered

- **WHEN** the directory is displayed
- **THEN** no giver/recipient assignment mapping appears anywhere in the view (the endpoint returns none and the UI requests no assignment resource).

## ADDED Requirements

### Requirement: Receipt confirmation and appreciation UI

The UI SHALL show an own-card "J'ai reçu mon cadeau !" button in the
"Participants, listes & livraison" section once the event is drawn; after
confirmation it SHALL show the received status plus optional appreciation
message and photo controls, and a revert action that warns before deleting
content.

#### Scenario: Confirm receipt from directory

- **WHEN** the user clicks "J'ai reçu mon cadeau !" on a drawn event
- **THEN** the UI POSTs `.../receipt`, shows the received status in the active locale, greys out the wishlist, and offers message/photo controls.

#### Scenario: Write or edit appreciation message

- **WHEN** the user enters or edits a message (<= 500 chars) and saves
- **THEN** the UI PATCHes `.../receipt` and shows the saved message on their directory card and to other members.

#### Scenario: Add or remove photos

- **WHEN** the user uploads a photo (max 5 photos, 5 MB, JPEG/PNG/WebP) or removes one
- **THEN** the UI posts to or deletes from `.../receipt/photos`, shows the gallery, and surfaces validation errors inline in the active locale.

#### Scenario: Revert with confirmation dialog

- **WHEN** the user clicks revert and confirms the warning that message and photos will be deleted
- **THEN** the UI DELETEs `.../receipt`, restores the confirmation button, and re-enables wishlist editing; cancelling leaves everything unchanged.

#### Scenario: Other members view receipt content

- **WHEN** another member loads the directory after a receipt is confirmed
- **THEN** that member sees the received badge, appreciation message if any, and photo gallery with member-gated image URLs.
