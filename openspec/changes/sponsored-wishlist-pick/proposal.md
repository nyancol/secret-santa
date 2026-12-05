# Proposal

## Why

Participants stare at an empty wishlist while the marketer already has gift ideas. A single global sponsored pick — set once per live campaign — gives every wishlist a one-click opt-in suggestion without auto-inserting anything.

## What Changes

- Single global sponsored pick, marketer-only, tied to the active campaign: one live pick at a time; saving replaces it; closing the campaign hides it.
- Marketer Studio section `Sponsored wishlist pick` (Stitch `node_9158332669299308241` desktop + `node_10512290372952813029` mobile): current live pick + remove with confirm, set/replace form (`label*` 1..300 + `url` optional `https:`), no-campaign / no-pick empty states, inline error + success.
- Wishlist section quick-add card (Stitch `node_15387620173587291239` desktop + `node_276722680918237367` mobile): `Sponsored` pill + `Partner gift pick` + title + domain link + `+ Add to wishlist` one-click; hidden when no pick is live.
- One-click add copies label+url to the caller's own event wishlist as a normal item (keeps `sponsored_id` provenance); never auto-inserts.
- Best-effort conversion counting via existing `ad_events` (`placement='wishlist-row'`); no new tracking pipeline in v1.

## Capabilities

### New Capabilities

- `santa-ads-pick`: single global sponsored pick CRUD scoped to the active campaign, marketer-only writes, member reads, one-click copy into own wishlist.
- `santa-ui-pick`: wishlist quick-add card and Studio pick section per the Stitch mockups, Evergreen tokens, `textContent`-only, `https:` links, en/fr/ga.

### Modified Capabilities

- `santa-profiles`: wishlist items gain nullable `sponsored_id` provenance; new `POST .../wishlist/from-sponsored/:sponsoredId` copy endpoint alongside existing wishlist CRUD.
- `santa-ui-participation`: wishlist section additionally renders the sponsored quick-add card and one-click add alongside existing list/add/edit/delete.

## Impact

- Backend: migration v5 (`sponsored_items` + `wishlist_items.sponsored_id`), new `src/ads/sponsored.routes.ts` (`GET/POST/PUT/DELETE /api/v1/sponsored-items*` + `POST /api/v1/events/:id/wishlist/from-sponsored/:sponsoredId`), `toItemJson` gains `sponsoredId`, OpenAPI picks up new paths automatically.
- Frontend: `public/event/wishlist.js` + `public/event/main.js` (fetch + render card + one-click POST + refresh), `event.html` styles (`.sponsored-*` reusing gold/primary tokens), `public/advertiser.html/js` (pick section with 4 states), `public/i18n.js` new keys.
- Ops: additive only; empty pick = hidden UI; rollback = hide section, wishlist copies remain as plain items. `mise run check` gates stay green.
