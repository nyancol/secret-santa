# Design

## Context

See proposal.md (Why). Current state that shapes the approach:

- Raw SQL migrations live in the `MIGRATIONS` array in `src/db/index.ts`; tables use composite FKs to `event_participants(event_id, user_id)` with `ON DELETE CASCADE` (schema is the source of truth; drizzle only mirrors `users`).
- Wishlist mutations exist in two places: `src/profiles/wishlist.routes.ts` (POST/PATCH/DELETE) and `POST /api/v1/events/:id/wishlist/from-sponsored/:sponsoredId` in `src/ads/sponsored.routes.ts`.
- Photo upload precedent: `@fastify/multipart` registered with size/file limits, MIME sniffing (`probeImage` in `src/ads/media.ts`), UUID filenames, disk storage under `config.adsMediaDir`, streamed serving with `nosniff` + `inline`. The ads serving route is public and must not be reused as-is.
- Directory payload built in `src/profiles/directory.routes.ts` (members + profiles + wishlists, never assignments); UI renders it in `public/event/directory.js`, wishlist editor in `public/event/wishlist.js`, strings in `public/i18n.js`.
- Event delete relies on FK cascade for DB rows (`src/events/event-crud.routes.ts`) — filesystem files need explicit collection before deleting the event.

## Goals / Non-Goals

**Goals:**

- One receipt per `(event, user)`, only after draw, self-service confirm/revert.
- Lock wishlist writes server-side on every mutation path; UI reflects the lock.
- Member-only visibility and serving of receipt content; no assignment data touched.
- Separate media lifecycle cleanly removed on revert and event deletion.

**Non-Goals:**

- Notifying the giver or organiser emails on confirmation.
- Moderation/reporting of messages or photos; rich text/HTML in messages.
- Assigning receipt confirmation on behalf of a participant (organiser included).
- Image resizing/thumbnailing/CDN; photo captions or reordering UI.
- Snapshotting the wishlist at confirmation time (existing items stay readable; edits are blocked).

## Decisions

### 1. Separate tables, not columns on `participant_profiles`

Append a migration to `MIGRATIONS`:

```sql
CREATE TABLE gift_receipts (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  message TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, user_id),
  FOREIGN KEY (event_id, user_id) REFERENCES event_participants(event_id, user_id) ON DELETE CASCADE
);
CREATE TABLE gift_receipt_photos (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (event_id, user_id) REFERENCES gift_receipts(event_id, user_id) ON DELETE CASCADE
);
CREATE INDEX idx_gift_receipt_photos_receipt ON gift_receipt_photos(event_id, user_id, position);
```

Rationale: `participant_profiles` is rewritten wholesale by the shipping-profile upsert — keeping receipts separate avoids accidental wipes, gives photos an owning FK, and keeps the shipping concern untouched. `message` nullable; empty string normalized to NULL.

### 2. Module layout and endpoints

New `src/gift-receipts/` module registered from `src/app.ts` like other domain modules:

| Method + path | Behavior |
| --- | --- |
| `POST /api/v1/events/:id/receipt` | Confirm own receipt (member, event `drawn`; 201; 409 `not_drawn` / `already_received`) |
| `PATCH /api/v1/events/:id/receipt` | Set/update/clear own `message` (<= 500 chars; 404 if no receipt) |
| `DELETE /api/v1/events/:id/receipt` | Revert: delete rows + files (200 `{removed:true}`; 404 if none) |
| `POST /api/v1/events/:id/receipt/photos` | Upload one photo (multipart, JPEG/PNG/WebP <= 5 MB, max 5 per receipt; 201) |
| `DELETE /api/v1/events/:id/receipt/photos/:photoId` | Remove own photo row + file |
| `GET /api/v1/events/:id/receipts/:userId/photos/:photoId` | Member-gated image serving (session + event membership) |

All endpoints rely on the existing global `/api/v1/*` session gate and shared `requireMember`/`getEvent` authz helpers; errors follow `{ error, details? }`. `already_received` is guarded by the primary key so concurrent confirms cannot duplicate.

### 3. Shared wishlist lock guard

Add `isWishlistLocked(sqlite, eventId, userId)` (or `assertWishlistEditable`) in `src/gift-receipts/access.ts`, checking for a `gift_receipts` row. Call it at the top of every mutation handler in `src/profiles/wishlist.routes.ts` and in `sponsored.routes.ts`'s `from-sponsored` add, returning 409 `{ error: "wishlist_locked" }`. Cross-user authz checks stay first so existing 403 behavior is preserved. UI disabling is cosmetic; the API is authoritative.

### 4. Photos: separate storage dir, member-gated serving

- Config: `giftMediaDir` (`GIFT_MEDIA_DIR`), default `${path.dirname(databasePath)}/receipts` (or tmpdir for `:memory:`), mirroring `adsMediaDir`; compose/env docs get the variable alongside ads media.
- Upload: register `@fastify/multipart` scoped to the receipts plugin with `limits: { fileSize: 5*1024*1024, files: 1 }`; buffer file, sniff MIME (reuse/extract `probeImage` from `src/ads/media.ts`), reject unsupported mime with 422, generate UUID filename, write into `giftMediaDir`, insert row in same request; if count already 5 before saving → 422 without touching disk.
- Serving: stream from `giftMediaDir` using `path.resolve` + prefix containment check (never trust filename), `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`, cache headers like ads. Unlike `/ads-media/:file`, the route is under `/api/v1/*` and additionally verifies the caller is an event member, so photos are not public.
- Photo refs in API use the member-gated URL, never raw filenames.

### 5. Directory extension

`src/profiles/directory.routes.ts` adds per-member `receipt: { receivedAt, message, photos: [{ id, url }] } | null`, built from a grouped query over `gift_receipts` + `gift_receipt_photos` (ordered by `position`). Payload still excludes assignments. Because all members already receive the directory, all members see receipts, messages, and photos with no separate visibility path.

### 6. Revert, deletion, and file cleanup

- Revert: collect photo filenames, delete receipt rows via cascade, then best-effort `unlink` each file. Missing files are ignored.
- Event delete: before `DELETE FROM events`, collect filenames for that event's photos; after successful delete, best-effort unlink. DB cascade handles rows. Orphaned files on unlink failure are acceptable (logged), never blocking the delete.

### 7. UI in the existing directory, not a new page

- `directory.js`: own card gets the "J'ai reçu mon cadeau !" button when event is drawn and no receipt; on POST success store receipt in client state and re-render. Every card renders a received badge, appreciation message (text content only, no HTML), and photo gallery for members.
- Message editor (own receipt): textarea with 500-char counter, PATCH on save; clear supported.
- Photos (own receipt): file input (accept jpeg/png/webp), enforced count 5 via server response; thumbnails with remove buttons; upload via `FormData` to receipt photos endpoint. Client-side size/type pre-check is convenience only.
- Revert: button opens confirm dialog warning that message and photos will be deleted; on confirm DELETE receipt, re-render.
- `wishlist.js`: when own receipt is confirmed, render items muted (`dir-wishlist-readonly`/locked class) with no add/edit/delete/reorder/sponsored-add controls. Sponsored add path in directory/ads UI also hidden/disabled while locked.
- `i18n.js`: add keys for button, badge, placeholders, save/edit/remove, validation and locked errors (`wishlist_locked`, `already_received`, `not_drawn`, photo size/type/count), revert warning, in en/fr/ga. API stays language-agnostic.

## Risks / Trade-offs

- [Orphan files if unlink fails after DB delete] → best-effort unlink + structured log; files unreachable once rows are gone (serving resolves via DB row, not disk scan).
- [Storage growth] → hard caps of 5 photos × 5 MB per receipt and one receipt per participant.
- [Privacy regression if photo route were public] → route lives under `/api/v1/*` with explicit membership check + tests for outsider/unauthenticated access.
- [Lock bypass through sponsored add or future mutation path] → single shared guard helper used by all current mutation handlers; tests cover both modules.
- [Message XSS] → store plain text, cap length, render via text nodes (`SantaApp.el` / textContent), never innerHTML.
- [Directory payload growth] → photo refs only, no base64; images fetched separately and can be lazy-loaded in gallery.

## Migration Plan

- Additive migration (new tables/index) runs automatically on startup via existing `runMigrations`; no backfill needed.
- New env var `GIFT_MEDIA_DIR` optional with default next to the DB; document in compose/env sample. Existing deployments work unchanged.
- Rollback: revert code and drop the two new tables; leftover media dir is harmless and can be deleted manually. No existing tables altered.
