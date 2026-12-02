# Tasks

## 1. Data model + marketer role

- [x] 1.1 Add migration for `is_knight`, `is_marketer`, `brick_hold`, `brick_sync`, `brique_user_id`, `brique_transfer_id`, `campaigns` (status incl. `closed` + singleton partial index on `active`), `ad_library` (banner-1200x120 + alt + optional URL) + `campaign_slots` (placement → library item) + `ad_events` (library_id, byDay zero-filled) + `marketer_checks` in `src/db/index.ts` + mirror in `src/db/schema.ts` + banner types in `src/ads/shapes.ts` and verify `mise run check` typecheck passes and fresh DB boots.
- [x] 1.2 Implement knight mapping (OIDC `groups` → `is_knight`, cumulative, dev logins are knights) + knight-only gates + `POST /api/v1/marketer/request` (service-user identity resolution: stored → by-sub → holders → transfers name match, 422 `brique_identity_unresolved` when unknown, local grant when Brique off) with tests for 403 `knight_required`, 422 unresolved, 403 non-marketer create and verify `vitest run tests/ads*` passes.
- [x] 1.3 Document brick-hold semantics (`blue` hold on marketer request, release on handoff/close) in OpenAPI description and verify `GET /api/v1/openapi.json` contains `/ads/*`.

## 2. Campaign lifecycle + shame payment

- [x] 2.1 Implement strict-singleton banner campaign CRUD (create auto-closes previous, starts `active`; `close` by owner-marketer or any knight; no submit/approve flow, live immediately) + Brique transfer on marketer request (`src/bricks/client.ts`) and verify lifecycle vitest (replace-on-create, close hides banner, Brique mocked) passes.
- [x] 2.4 Implement watchdog `src/bricks/watchdog.ts` (`WATCHDOG_INTERVAL_MS` 5min + on-write hook, compare blue holder, revoke marketer keeping knight + auto-close campaign to `closed` on mismatch, `briqueVerified` flag, `marketer_checks` audit) and verify handoff auto-close + Brique-down tests pass.
- [x] 2.2 Implement library upload (`multipart` file + format `banner-1200x120` + alt 1..125 + optional URL; any aspect accepted, stretched to slot; other formats → 422 `wrong_shape`) + slot assignment `PUT /campaigns/:id/slots/top-header` (replace live banner, 409 deleting assigned item) returning 422 `{error: validation_error}` and verify valid/invalid payload tests pass.
- [x] 2.3 Add live Brique holder + `briqueVerified` flag to marketer/campaign payloads and verify serve reflects watchdog state.

## 3. Serve + tracking

- [x] 3.1 Implement `GET /api/v1/ads/serve?placement=top-header` (only v1 placement, others 422) returning `BannerCreative` + `clickable` + `viewToken` (single active, `ADS_ENABLED` kill-switch → 204, logged-in only) + `GET /ads-media/:file` same-origin static with immutable cache and verify serve returns shape or 204 as appropriate.
- [x] 3.2 Implement impression/click (reject when `link==null` → 422 `not_clickable`)/dismiss with `viewer_hash` day-dedupe + `GET /campaigns/:id/stats` day table (views/clicks per day since first serve, zero-filled) + totals/CTR and verify counts + CTR math in tests.
- [x] 3.3 Add OTEL spans + `rateLimitPresets.ads` for serve/track and verify no `/api/health` span regression and `mise run check` lint passes.

## 4. Top banner slot UI

- [x] 4.1 Create `public/ads.js` with top-header banner renderer (`serve('top-header')` → `#top-ad-banner` below header on logged-in views only, `<img loading=lazy width=1200 height=120 alt>`, `textContent`-only, no attribution (anonymous), `IntersectionObserver` impression, `?noads` bypass, GIF freeze on reduced-motion, `rel=noopener` links) and verify banner renders with impression fired once.
- [x] 4.2 Wire `#top-ad-banner` (1200×120 stretched, 110px desktop / 72px mobile, anonymous, no label) into `index.html`/`event.html` below `.site-header` (hidden on login / logged-out) with Evergreen styles and verify clickable banner navigates with `rel=noopener`, static does not.
- [x] 4.3 Enforce `textContent`-only rendering + `https:` URL validation client-side and verify `isHttpsUrl`/`validateAlt`/`validateFormat` unit tests pass.

## 5. Studio, dashboard, moderation + i18n

- [x] 5.1 Build `public/advertiser.html` + `advertiser.js` studio with 4 conditional states (knights lock / take-brick checkbox+confirm / create-campaign / full studio: library grid + `top-header` picker + Save/Discard + saved banner) per Stitch Marketing mockup (Evergreen, no CDN, i18n) and verify create→upload→assign→save flow works end-to-end (vitest API flow + manual browser check pending mockup review).
- [x] 5.2 Build dashboard day table (views + clicks per day since launch, zero-filled) + totals/CTR/sparkline/annoyance + Close state with auto-refresh and verify numbers match `GET /stats` fixture.
- [x] 5.3 Add Close campaign in studio (marketer, confirm) + closed-state handling and verify closed campaign stops serving on next fetch (API still accepts any knight).
- [x] 5.4 Add `ads.*` + `nav.marketing` + new `error.*` i18n keys for en/fr/ga in `public/i18n.js` + shared `app.js` error map and verify language switcher shows translated labels with no missing-key fallback.
- [x] 5.5 Run full `mise run check` (typecheck + lint + format:check + vitest 85/70/80/80 coverage gates) and verify green before review (preprod-verify read-only left for human at review time).
