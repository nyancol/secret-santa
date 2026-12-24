# Proposal

## Why

Participants who receive a gift (often shipped by mail) have no way to tell the event they got it, and the organiser/group has no record of delivery. Letting each recipient confirm receipt, lock their wishlist, and optionally share an appreciation message and photos closes the loop on the Secret Santa exchange without adding any assignment data to the app.

## What Changes

- New per-participant **gift receipt** state per event, available once the event is `drawn`: a recipient confirms receipt of their own gift; this locks their wishlist read-only and exposes a received badge to all event members.
- Optional **appreciation message** (plain text, length-capped) and optional **photos** (jpg/png/webp, server-enforced count/size limits) attached to the receipt; both editable/addable/removable later. Message and photos are visible to **all event members** in the participant directory.
- **Revert** of the receipt (confirmation dialog): deletes the message and all photos (rows + stored files), unlocks the wishlist, and restores the button.
- Server-side **wishlist write lock** while receipt is confirmed — applied to all wishlist mutation paths, including the sponsored-pick add endpoint.
- Dedicated member-gated gift-photo upload + serving endpoints and a separate gift media directory; receipt rows and files cleaned up on event deletion.
- UI in the "Participants, listes & livraison" directory: own-card receipt button/status + message/photo editor; all cards show received badge + message + photo gallery; strings in en/fr/ga.

## Capabilities

### New Capabilities

- `gift-receipts`: per-event/participant receipt confirmation (create/revert), optional appreciation message and photo upload/edit/remove, received state visibility to all members, member-gated photo serving, storage and cleanup lifecycle.

### Modified Capabilities

- `santa-profiles`: own wishlist mutations are rejected while the caller has confirmed receipt of their gift.
- `santa-ui-participation`: directory renders the receipt confirmation button/status, locks the wishlist as read-only when received, and renders the appreciation message + photo gallery for all members.

## Impact

- New API surface (additive, versioned `/api/v1/*`): receipt get/confirm/update/revert, photo upload/delete, and photo serving endpoints; directory payload extended with receipt data (message, photo refs, receivedAt) — never assignments.
- New SQLite migration: `gift_receipts` and `gift_receipt_photos` tables; event deletion also removes receipt rows and files.
- New config for a separate gift media directory (not shared with `adsMediaDir`); multipart upload limited and MIME-sniffed like the ads pattern; serving requires session + event membership (not public).
- Wishlist routes (`src/profiles/wishlist.routes.ts`) and sponsored-pick add (`src/ads/sponsored.routes.ts`) share a receipt lock guard.
- UI modules: `public/event/directory.js`, `public/event/wishlist.js`, `public/event/shared.js`, `public/i18n.js` (en/fr/ga), `public/styles.css`.
- Existing auth, error shape (`422 validation_error`, `403 forbidden`, `409`), and i18n contract unchanged. No breaking changes.
