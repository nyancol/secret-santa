# Spec Delta

## MODIFIED Requirements

### Requirement: Own wishlist

The system SHALL let each participant manage their own ordered wishlist items
(`label` required, `url`, `priceHint`, `priority`) with add, update/reorder via
`PATCH /api/v1/events/:id/wishlist/:itemId`, and delete; users SHALL NOT modify
another participant's items. While the caller has confirmed gift receipt for
the event, all wishlist mutations (including sponsored-pick adds) SHALL be
rejected with 409 `{ error: "wishlist_locked" }`; reads stay available.

#### Scenario: Add wishlist item

- **WHEN** a participant POSTs `/api/v1/events/:id/wishlist` with a label
- **THEN** the response is 201 with the item including its position.

#### Scenario: Update wishlist item

- **WHEN** a participant PATCHes their own item (label/url/priceHint/priority/position)
- **THEN** the response is 200 with the updated item and siblings reordered if position changed.

#### Scenario: Delete wishlist item

- **WHEN** a participant DELETEs their own item
- **THEN** the response is 200 and the item is removed with siblings reordered.

#### Scenario: Cross-user wishlist write forbidden

- **WHEN** user A POSTs or DELETEs on user B's wishlist
- **THEN** the response is 403.

#### Scenario: Wishlist locked after receipt confirmation

- **WHEN** a participant with a confirmed receipt POSTs, PATCHes, or DELETEs `/api/v1/events/:id/wishlist` or adds a sponsored pick via `POST /api/v1/events/:id/wishlist/from-sponsored/:sponsoredId`
- **THEN** the response is 409 `{ error: "wishlist_locked" }` and the wishlist is unchanged.

#### Scenario: Locked wishlist remains readable

- **WHEN** a caller GETs `/api/v1/events/:id/wishlist` while the receipt is confirmed
- **THEN** the response is 200 with the existing items.

#### Scenario: Wishlist unlocked after revert

- **WHEN** the participant reverts their receipt and then adds or edits an item
- **THEN** the mutation succeeds and the wishlist is updated.
