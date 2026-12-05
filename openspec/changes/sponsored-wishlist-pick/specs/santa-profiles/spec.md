# Spec Delta — santa-profiles

## MODIFIED Requirements

### Requirement: Own wishlist

The system SHALL let each participant manage their own ordered wishlist items (`label` required, `url`, `priceHint`, `priority`) with add, update/reorder via `PATCH /api/v1/events/:id/wishlist/:itemId`, and delete; users SHALL NOT modify another participant's items. Items copied from the live sponsored pick carry a nullable `sponsored_id` provenance field exposed as `sponsoredId`, and can be added via `POST /api/v1/events/:id/wishlist/from-sponsored/:sponsoredId` which appends a copy of the pick's label+url to the caller's own list.

#### Scenario: Add wishlist item

- **WHEN** a participant POSTs `/api/v1/events/:id/wishlist` with a label
- **THEN** the response is 201 with the item including its position.

#### Scenario: Add wishlist item from sponsored pick

- **WHEN** an event member POSTs `/api/v1/events/:id/wishlist/from-sponsored/:sponsoredId` for the live pick
- **THEN** the response is 201 with the copied item appended at the end including `sponsoredId`.

#### Scenario: Update wishlist item

- **WHEN** a participant PATCHes their own item (label/url/priceHint/priority/position)
- **THEN** the response is 200 with the updated item and siblings reordered if position changed.

#### Scenario: Delete wishlist item

- **WHEN** a participant DELETEs their own item
- **THEN** the response is 200 and the item is removed with siblings reordered.

#### Scenario: Cross-user wishlist write forbidden

- **WHEN** user A POSTs or DELETEs on user B's wishlist
- **THEN** the response is 403.
