# Spec Delta — santa-ui-pick

## Purpose

Wishlist quick-add card for participants and Studio pick section for the marketer, per Stitch wishlist (`node_15387620173587291239` + mobile `node_276722680918237367`) and Studio (`node_9158332669299308241` + mobile `node_10512290372952813029`).

## ADDED Requirements

### Requirement: Wishlist sponsored quick-add card

The UI SHALL render a `Sponsored` quick-add card between the wishlist list and the add-item form when a live pick exists, and hide it when none exists.

#### Scenario: Card visible with live pick

- **WHEN** `GET /api/v1/sponsored-items` returns a pick and the user opens their event wishlist
- **THEN** the UI shows `Sponsored` pill + `Partner gift pick` + title + domain link (`https:`, `rel=noopener`) + `+ Add to wishlist` button.

#### Scenario: Card hidden without pick

- **WHEN** no pick is live (empty list, no campaign, or `?noads`-independent fetch returns none)
- **THEN** no sponsored card is rendered and existing wishlist CRUD is unchanged.

#### Scenario: One-click add

- **WHEN** the user clicks `+ Add to wishlist` and the copy POST returns 201
- **THEN** the UI appends the item to the own list and shows the added confirmation without a page reload; on error it shows the inline wishlist error.

### Requirement: Studio sponsored pick section

The UI SHALL render a `Sponsored wishlist pick` section in the Marketing Studio for the marketer, with no-campaign / no-pick / live-pick / set-replace / remove-confirm / error / success states per the Stitch mockups.

#### Scenario: No campaign state

- **WHEN** the marketer opens the Studio with no active campaign
- **THEN** the pick section shows the no-campaign empty state and disables the set form.

#### Scenario: Set/replace and remove

- **WHEN** the marketer saves a valid label + optional `https:` url
- **THEN** the UI persists it and shows the live pick plus success; remove requires inline confirm and on success shows the no-pick empty state.

#### Scenario: Validation and i18n

- **WHEN** the label is empty/overlong or the URL is non-`https:`
- **THEN** the UI shows the inline error and preserves input; all strings resolve via `wishlist.*`/`ads.*` keys in en/fr/ga with no missing-key fallback.
