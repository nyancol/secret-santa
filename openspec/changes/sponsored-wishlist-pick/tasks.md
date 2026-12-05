# Tasks

## 1. Data model + sponsored pick API

- [x] 1.1 Add migration v5 (`sponsored_items` + `wishlist_items.sponsored_id` + indexes, one-live-per-campaign) in `src/db/index.ts`, mirror in `src/db/schema.ts`, extend `WishlistRow`/`toItemJson` with `sponsoredId`, and verify `mise run check` typecheck passes and fresh DB boots.
- [x] 1.2 Implement `src/ads/sponsored.routes.ts` (list/create/update/delete + `POST /events/:id/wishlist/from-sponsored/:sponsoredId` with member + marketer gates, 409 without active campaign, best-effort `wishlist-row` tracking), register in `src/app.ts`, and verify `vitest run tests/sponsored-wishlist-pick.test.ts` passes for CRUD gates, validation, one-click copy, and close-hides-pick.

## 2. Wishlist quick-add card

- [x] 2.1 Render sponsored card in `public/event/wishlist.js` + fetch in `public/event/main.js` (`state.sponsoredPick`) between list and add form per Stitch desktop/mobile, with `textContent`-only, `https:` `rel=noopener` link, one-click POST + refresh + inline error, and verify manual browser check shows/hides card with and without a live pick.
- [x] 2.2 Add `.sponsored-*` Evergreen styles in `public/event.html` (dashed gold card, pill badge, evergreen CTA, 640px stack) and `wishlist.sponsored*` i18n keys en/fr/ga in `public/i18n.js`, and verify language switcher shows translated card with no missing-key fallback.

## 3. Studio pick section

- [x] 3.1 Build `Sponsored wishlist pick` section in `public/advertiser.html` + `public/advertiser.js` with no-campaign / no-pick / live + remove-confirm / set-replace form + error/success states per Stitch mockups, marketer-only, and verify create→replace→remove flow works end-to-end in the browser.
- [x] 3.2 Add `ads.pick*` i18n keys en/fr/ga and error mapping for `bad_label`/`bad_url`/`bad_state`, and verify validation messages translate with no missing-key fallback.

## 4. Verification

- [x] 4.1 Run full `mise run check` (typecheck + lint + format:check + vitest 85/70/80/80 coverage gates) and verify green before review.
