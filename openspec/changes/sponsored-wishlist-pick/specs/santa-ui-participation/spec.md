# Spec Delta — santa-ui-participation

## MODIFIED Requirements

### Requirement: Own wishlist CRUD

The UI SHALL list, add, edit, and delete the caller's own wishlist items for the event. When a live sponsored pick exists, the UI SHALL additionally render the sponsored quick-add card between the list and the add form and let the user add it with one click via `POST .../wishlist/from-sponsored/:sponsoredId`.

#### Scenario: Add item

- **WHEN** the user submits a label (plus optional url, priceHint, priority)
- **THEN** the UI POSTs to `.../wishlist` and appends the returned item on 201.

#### Scenario: Add sponsored pick with one click

- **WHEN** a live pick is shown and the user clicks `+ Add to wishlist`
- **THEN** the UI POSTs to `.../wishlist/from-sponsored/:sponsoredId` and appends the returned item on 201, showing the added confirmation.

#### Scenario: Edit item

- **WHEN** the user edits an item and PATCH succeeds
- **THEN** the UI shows the updated values.

#### Scenario: Delete item

- **WHEN** the user deletes an item and DELETE succeeds
- **THEN** the UI removes it from the list.
