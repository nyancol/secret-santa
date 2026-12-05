# Design

## Context

See proposal.md Why. Current: Fastify 5 + SQLite (DDL in `src/db/index.ts` MIGRATIONS, mirror in `src/db/schema.ts`), static `public/` no bundler, session guard on `/api/v1/*`, `sponsored-prank-ads` banner v1 done (singleton active campaign, marketer = blue holder, `ad_events` with `placement` free-text + `kind` CHECK). Wishlist lives in `src/profiles/wishlist.routes.ts` + `public/event/wishlist.js`. Stitch sources: wishlist desktop `node_15387620173587291239` + mobile `node_276722680918237367`, Studio desktop `node_9158332669299308241` + mobile `node_10512290372952813029`.

## Goals / Non-Goals

**Goals:**

- One live pick per active campaign, marketer-write / member-read, one-click copy preserving anonymity of banner flow.
- Wishlist + Studio UI pixel-aligned to the Stitch sections above in Evergreen tokens, `textContent`-only, no CDN.

**Non-Goals:**

- Multi-pick lists, scheduling, per-event picks, price/image fields, dedicated stats pipeline — deferred.
- No changes to draw, visibility, banner serve/track, brick transfer, watchdog.

## Decisions

**1. Single table `sponsored_items` + `wishlist_items.sponsored_id` provenance.**

Migration v5: `sponsored_items(id, owner_id→users, label, url NULL, campaign_id→campaigns NULL, created_at, updated_at)` + partial unique index for one live row per campaign; `ALTER TABLE wishlist_items ADD COLUMN sponsored_id REFERENCES sponsored_items ON DELETE SET NULL` + index. Copies stay plain items after delete/close (null provenance).
Alternative: JSON column or reuse `ad_library` — rejected (banner shape ≠ gift label+link; need per-pick query + provenance join).

**2. Endpoints in `src/ads/sponsored.routes.ts` (no Brique round-trip).**

- `GET /api/v1/sponsored-items` → `{ items: [...] }` (live pick or `[]`; hide card on empty).
- `POST /api/v1/sponsored-items {label, url?}` (marketer, 409 `bad_state` without active campaign) / `PUT /:id` (owner-marketer) / `DELETE /:id` (nulls copies then deletes).
- `POST /api/v1/events/:id/wishlist/from-sponsored/:sponsoredId` (member check via existing `requireMember`; appends at `MAX(position)+1`; returns wishlist JSON with `sponsoredId`).
- Validation mirrors banner rules: label 1..300 trimmed, url empty→NULL else `isHttpsUrl`; errors `{error: validation_error, details: bad_label|bad_url}`; 401/403 per guards.
- Tracking reuses `ad_events(kind='click', placement='wishlist-row', campaign_id=active or NULL, view_token='sponsored:<spId>:<wishlistId>')`, best-effort try/catch so older DB CHECKs never break the 201.

**3. Frontend split.**

- `public/event/wishlist.js`: new `renderSponsoredCard()` between `<ol>` and add form; `GET sponsored-items` loaded alongside wishlist in `public/event/main.js refresh()` into `state.sponsoredPick`; Add button disables while pending, POSTs copy endpoint, then `refresh()`. `event.html` adds `.sponsored-*` rules reusing `--gold-detail/--surface-container-low/--primary` (dashed card, pill badge, evergreen CTA; mobile stacks per existing 640px pattern).
- `public/advertiser.js/html`: new pick section with the 4 Stitch states (no-campaign / no-pick / live+remove-confirm / form+error+success); `PUT` for edits; `textContent` only; `rel=noopener` links.
- `public/i18n.js`: `wishlist.sponsored*` + `ads.pick*` keys en/fr/ga; `app.js` error map passthrough.

**4. Campaign tie.**

Pick stores `campaign_id` of the campaign active at save time; `GET` filters to currently-active campaign id (empty when none/closed); close hides card without deleting row (audit retained).

## Risks / Trade-offs

- [Double-submit → two copies] → disable button while pending; duplicates allowed by design (each is a distinct wish).
- [Stale pick shown after close] → client refetches pick on every wishlist refresh; close returns `[]`.
- [SQLite CHECK on `ad_events.kind`] → tracking wrapped in try/catch; copy 201 never depends on it.
- [Single-pick race (two saves)] → last-write-wins inside a transaction deleting siblings for the campaign; acceptable for prank scale.

## Migration Plan

1. Land v5 additive migration (no backfill; existing wishlists get `sponsored_id NULL`).
2. Ship API + wishlist card + Studio section behind session auth; empty pick = hidden (no kill-switch needed).
3. Rollback: hide section; copies remain as plain wishlist items.

## Open Questions

- None blocking. Follow-up: dedicated `sponsored_adds` day table in the Studio dashboard if `wishlist-row` click counting proves insufficient.
