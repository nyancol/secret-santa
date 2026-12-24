# Tasks

## 1. Schema and config

- [x] 1.1 Append a `MIGRATIONS` entry in `src/db/index.ts` creating `gift_receipts`, `gift_receipt_photos`, and the receipt photos index with FKs/cascades per design.md; verify with a migration test that tables exist and deleting an event cascades receipt rows.
- [x] 1.2 Add `giftMediaDir` to `src/config.ts` (`GIFT_MEDIA_DIR`, default sibling `receipts` dir next to DB / tmpdir for `:memory:`), document it in `.env.sample` and compose env as applicable; verify config test/default resolves and `npm run typecheck` passes.

## 2. Receipt API

- [x] 2.1 Create `src/gift-receipts/` routes registered in `src/app.ts` implementing `POST/PATCH/DELETE /api/v1/events/:id/receipt` with authz, drawn-state checks, 500-char message validation, empty→NULL, and 409/404/403/401 error mapping; verify with integration tests covering confirm, duplicate, pre-draw, outsider, unauthenticated, message set/edit/clear/too-long/missing-receipt, and revert.
- [x] 2.2 Extend `GET /api/v1/events/:id/participants` in `src/profiles/directory.routes.ts` with each member's `receipt` (`receivedAt`, `message`, ordered photo refs) while keeping assignments absent; verify test asserts receipts appear for all members and no `giver`/`giftee` fields.
- [x] 2.3 Ensure revert deletes receipt rows and returns 404 when absent; verify test asserts directory shows no receipt after revert.

## 3. Wishlist lock

- [x] 3.1 Add shared lock helper in `src/gift-receipts/access.ts` and enforce 409 `wishlist_locked` on POST/PATCH/DELETE in `src/profiles/wishlist.routes.ts` while receipt is confirmed, keeping GET readable and cross-user 403 precedence; verify with tests for locked mutations and readable GET.
- [x] 3.2 Enforce the same lock on `POST /api/v1/events/:id/wishlist/from-sponsored/:sponsoredId` in `src/ads/sponsored.routes.ts`; verify with a test that locked sponsored add returns 409 and leaves wishlist unchanged, and revert unlocks edits.

## 4. Photos: upload, serving, cleanup

- [x] 4.1 Implement multipart upload in `src/gift-receipts/` (scoped `@fastify/multipart` limits 5 MB/1 file, MIME sniff JPEG/PNG/WebP reusing/extracting ads `probeImage`, max 5 photos per receipt, UUID filenames into `giftMediaDir`, 404 when unconfirmed, 422 on type/size/count) and `DELETE .../receipt/photos/:photoId`; verify tests cover valid upload, pre-confirm, bad type, over-size, 6th photo, remove own/unknown/foreign photo.
- [x] 4.2 Implement member-gated `GET /api/v1/events/:id/receipts/:userId/photos/:photoId` streaming with path containment, `nosniff`, `inline`; verify tests cover member 200 and outsider 403/unauthenticated 401.
- [x] 4.3 Wire file cleanup: revert unlinks photo files; event deletion collects and unlinks event's receipt photo files after DB delete; verify tests assert files removed on revert and event delete (and missing files tolerated).

## 5. Directory UI and i18n

- [x] 5.1 Update `public/event/directory.js` (and `shared.js`/`state.js` as needed) to render own-card "J'ai reçu mon cadeau !" button on drawn events, received badge/status, message editor with 500-char limit, photo upload/remove gallery, and revert confirmation dialog; render other members' badge, plain-text message, and photo gallery; verify with `tests/ui-*.test.ts` additions or DOM-level assertions plus `npm run typecheck`.
- [x] 5.2 Update `public/event/wishlist.js` (and sponsored-add UI) to render the own wishlist muted/read-only with controls disabled when receipt confirmed and re-enable after revert; verify with a UI test asserting locked controls absent/disabled and restored state.
- [x] 5.3 Add en/fr/ga strings in `public/i18n.js` for receipt button/badge, message/photo controls and errors, revert warning, and `wishlist_locked`/`already_received`/`not_drawn`; add muted/locked styles in `public/styles.css`; verify key parity across locales in a test and run `npm run format:check`.

## 6. Integration verification

- [x] 6.1 Run `mise run check` (typecheck, lint, format:check, vitest with coverage thresholds) and confirm all tests pass with new coverage.
- [x] 6.2 Smoke-test the full flow against a local dev server or test harness: confirm → wishlist locked + message/photo visible to another member → edit/remove content → revert deletes content and unlocks wishlist.

## Workflow follow-up

- Archive the change after human merge; ensure deltas are synced to `openspec/specs/` before moving the change to `openspec/changes/archive/YYYY-MM-DD-gift-receipt-confirmation/`.
