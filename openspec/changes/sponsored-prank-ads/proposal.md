# Proposal

## Why

Secret Santa is too wholesome. Friends want a satire channel — pay to prank the whole site with clever fake ads (socks empires, Glühwein futures, “your giftee deserves better”). A lightweight, site-wide advertiser role turns that mischief into a first-class, moderated feature with funny “payment” instead of real money.

## What Changes

- Roles are cumulative (`knight` from PocketID `Les Chevaliers de l'Amitié` group + singleton `marketer` = blue-brick holder). Marketing UI requires knight + Brique login. Requesting marketer = taking blue; losing blue = losing marketer (knight kept, watchdog auto-closes campaign). Visible badges.
- Single active banner campaign globally (`draft → pending_shame → active → closed`, 409 on second activate), owned by the marketer; marketer can Close anytime (banners disappear); brick handoff auto-closes the old campaign.
- Fake checkout where price = accepting ownership of the blue brick of shame (`brique.patates.club`): campaign activation records `brickHold: blue` + timestamp; releasing/retiring returns it. Red brick (honor) untouched, shown for contrast.
- v1 placement (no CDN, Evergreen tokens): single top banner below the site header, above first containers, on all logged-in views (`/` + `/event.html`, never on login). Standardized size `top-header` (source 1200×120, slot full-width × 110px desktop / 72px mobile, stretched via `object-fit: fill`).
- Rotation + caps: single active campaign so no rotation; `?noads` + `prefers-reduced-motion` (freeze GIF) respect; banner hidden when logged out.
- Tracking: `impression` + `click` events (same-origin fetch, session-required), aggregated by day since launch into marketer dashboard: views + clicks per day, totals, CTR, “annoyance score”.
- Creative options v1: marketer `library` (multiple JPEG/PNG/WebP/GIF incl. animated + banner format + alt + optional URL) + `slot assignment` (`top-header` → library item, changeable anytime without new campaign). Self-hosted media (PNG/JPEG/WebP/GIF ≤2MB); stretched to slot; clickable when link set, static otherwise. Other shapes (interstitial, wishlist-row) deferred to later.
- Moderation: image review (alt required 1..125), optional link `https:` allowlist, blocklist, organiser reject with reason, instant kill-switch (`ADS_ENABLED=false` or pause).
- i18n (en/fr/ga) for all new strings via existing `public/i18n.js` pattern.

## Capabilities

### New Capabilities

- `santa-ads`: Singleton marketer (= blue holder, Brique-gated), single active banner campaign, blue-brick transfer payment, watchdog reconciler, serving + impression/click tracking API under `/api/v1/*`.
- `santa-ui-ads`: Ad placements, Brique-gated marketer studio (create/pay/monitor, locked without Brique login), and moderation controls in Evergreen style.

### Modified Capabilities

- None — purely additive. Existing event/profile/wishlist behaviours unchanged; ads render around them.

## Impact

- Backend: new `src/ads/` routes + service, new `src/bricks/client.ts` (PocketID `client_credentials`, resource `https://brique.patates.club`, `read:bricks write:bricks`, direct `transfer`/`seize`, fail-open `pending_sync`), Drizzle/SQLite migration (`advertisers`, `campaigns`, `creatives`, `ad_events` + `media` columns + `brick_sync`/`brique_transfer_id`), self-hosted media store (`data/ads/` served same-origin), OpenAPI additions (multipart upload), OTEL spans for serve/track + `brick.*`. v1 serves only `top-header` banner.
- Frontend: `public/ads.js` + `public/advertiser.html` (library grid + slot-assignment picker + dashboard with day table + brick-hold badge `briqueVerified`), patches to `public/index.html`, `public/event.html`, `public/styles.css` (new `.ad-*` classes reusing gold/coral tokens + `.ad-media` responsive rules), `public/i18n.js` strings.
- Ops: `ADS_ENABLED`, `ADS_DAILY_CAP`, `ADS_MAX_MEDIA_MB`, `BRICK_ENABLED`, `BRICK_API_URL` (preprod → `https://brique-staging.patates.club`, prod → `https://brique.patates.club`), `BRICK_API_RESOURCE=https://brique.patates.club`, `BRICK_CLIENT_ID`, `BRICK_CLIENT_SECRET` (Arcane-managed, never commit) env vars; `mise run check` must stay green (85/70/80/80 coverage).
- Risks: prank fatigue → caps + kill-switch; XSS via ad copy → strict escaping + no raw HTML + URL allowlist; abusive imagery → approver image preview + GIF frame cap + mime/size checks; privacy → no cross-user targeting, only aggregate counts; storage bloat → 2MB cap + orphan cleanup.
