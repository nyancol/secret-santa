# Design

## Context

See proposal.md Why. Current: Fastify 5 + SQLite (Drizzle mirror in `src/db/schema.ts`, DDL source of truth in `src/db/index.ts` MIGRATIONS), static `public/` (no bundler, no CDN), session cookie guard on `/api/v1/*`, CSP `scriptSrc 'self'`, `imgSrc 'self' data: blob: https:` (allows self-hosted media), `mise run check` gates. v1: banner-only, top-header slot, logged-in views only, same-origin.

## Goals / Non-Goals

**Goals:**

- Knight (cumulative, OIDC group) + marketer = blue holder (singleton), one active banner campaign, Brique-gated studio, watchdog-enforced with auto-close on handoff.
- Single top-header banner slot (standardized size) that never breaks core flows, with kill-switch.
- Aggregate-only analytics + satire-friendly studio in Evergreen style.

**Non-Goals:**

- Real money / Stripe, video/audio creatives, external hotlinked media, per-user targeting, external ad network.
- No change to draw algorithm, visibility rules, or wishlist semantics.

## Decisions

**1b. Base shapes (primitives → composed placements).**

Primitives (server-validated, client-rendered):

```ts
type AdMedia = {
  kind: "image";
  url: string; // same-origin /ads-media/<id>.<ext>
  mime: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  width: number | null; height: number | null; // probed at upload
  alt: string; // 1..125ch, required for a11y
  animated: boolean; // true iff gif + >1 frame
};
type AdLink = { url: string } | null; // null = static; else https: only, opens _blank noopener
type BannerFormat = "banner-1200x120"; // v1 only; later: "mid-feed", ...
type PlacementId = "top-header"; // v1 only slot
type LibraryItem = {
  id: string; ownerId: string; format: BannerFormat;
  media: AdMedia; link: AdLink; createdAt: number;
};
type SlotAssignment = { campaignId: string; placement: PlacementId; libraryItemId: string };
type BannerCreative = { // what serve returns
  shape: "banner"; id: string; libraryItemId: string; campaignId: string;
  media: AdMedia; link: AdLink; placement: PlacementId;
};
```

Library (marketer-owned, many items) + slot assignment (one library item per placement per campaign, swappable anytime). v1: single format `banner-1200x120` (source 1200×120, stretched to slot via `object-fit: fill`), single slot `top-header` (full main width × 110px desktop / 72px mobile, below `.site-header`, hidden when logged out). Future formats/slots add union members + placements.
- Banners carry no attribution (anonymous pranks) and freeze GIFs under `prefers-reduced-motion` (first frame).
- Alternative considered: free-form HTML creatives — rejected (XSS, CSP `scriptSrc 'self'`, no layout guarantees).

**1. Data model: marketer derived from blue + singleton campaign + media store.**

- `users.is_knight INTEGER 0/1` (from OIDC `groups` claim `chovaliers` (PocketID technical group name), cumulative with organiser/member), `users.is_marketer INTEGER 0/1` (cached; truth = Brique blue holder), `users.brick_hold TEXT NULL|'blue'`, `users.brique_user_id INTEGER NULL` (Brique id for transfer `to`), `users.brick_sync TEXT DEFAULT 'ok'`.
- `campaigns(id, owner_id FK users, name, status CHECK(status IN ('active','closed')) DEFAULT 'active', brick_hold, brick_sync, brique_user_id, brique_transfer_id, reject_reason, created_at, updated_at)` with singleton partial index on `active`. Strict singleton: create auto-closes any previous non-closed row. `closed` is terminal (banner disappears). Holder change auto-closes.
- `ad_events(id, campaign_id, library_id, placement DEFAULT 'top-header', kind impression|click|dismiss|brick_hold|brick_release, viewer_hash, view_token, day, created_at)` + `marketer_checks(id, checked_at, blue_holder_brique_id, match, action, created_at)` audit for the watchdog.
- `ad_library(id, owner_id FK users, format CHECK(format IN ('banner-1200x120')), media_url NOT NULL, media_mime, media_w, media_h, media_alt NOT NULL, link_url NULL, created_at)` — marketer library, many items. `campaign_slots(campaign_id FK cascade, placement DEFAULT 'top-header', library_id FK ad_library, updated_at, PRIMARY KEY(campaign_id, placement))` — slot assignment, swappable anytime; deleting the assigned item → 409.
- Files under `data/ads/` served via `GET /ads-media/:file` (same-origin, `Cache-Control: public, max-age=31536000, immutable`, `Content-Type` from allowlist, `Content-Disposition: inline`). Library row stores path + probed dims/frames.
- `ad_events(id, campaign_id, library_id, placement DEFAULT 'top-header', kind impression|click|dismiss, viewer_hash, day, created_at)` — `viewer_hash = sha256(session_user_id + day + pepper)` so the marketer sees only aggregates.
- Upload validation: magic-byte sniff (not just ext), ≤2MB (`ADS_MAX_MEDIA_MB`), any aspect accepted (stretched to 1200×120 slot), GIF frames ≤60 / duration ≤10s, strip EXIF on write, orphan cleanup job on creative delete.
- Alternative: single JSON blob — rejected (can't query CTR per placement/day).
- Migration: append-only `MIGRATIONS` entry + mirror in `schema.ts`.

**2. API under `/api/v1/ads/*` (session + knight gates; no Brique login).**

- `POST /marketer/request {brickAttest}` (checkbox consent; service-user identity resolution: stored → by-sub → holders → transfers; skips transfer if already holding) → grant marketer; `GET /marketer/me` → `{isKnight, isMarketer, brickHold, briqueUserId, briqueVerified}`; `POST /campaigns {name}` (marketer only; auto-closes previous non-closed, creates `active`); `GET /campaigns/active`; `POST /campaigns/:id/close` (marketer in studio; API additionally accepts any knight). No submit/approve/reject/pending in v1 (live immediately).
- `POST /library` (multipart file + format `banner-1200x120` + alt + optional URL) → `{item: LibraryItem}`; `PUT /library/:id` (alt/link); `DELETE /library/:id` (409 if assigned, else deletes file); `PUT /campaigns/:id/slots/top-header {libraryItemId}` → `{assignment}` (live immediately, no campaign restart). Non-banner formats → 422 `wrong_shape`.
- `GET /ads/serve?placement=top-header` (only v1 placement; others → 422) → single active `{creative: BannerCreative, marketer, briqueVerified, viewToken}` or 204; filtered by `ADS_ENABLED`. Requires Santa session (logged-in only); logged-out → 401 and UI renders no slot.
- `POST /ads/:creativeId/impression {viewToken}`, `POST .../click` (only when `link != null`, else 422 `not_clickable`), `POST .../dismiss`; `GET /campaigns/:id/stats?days=30` → `{totals{impressions,clicks,dismissals}, ctr, byDay}` (single placement, no adopt in v1).
- Errors share `{error, details?}`; validation 422; 401/403 per existing rules. Rate-limit serve/track tighter (e.g. 120/min) via `rateLimitPresets`-style preset.
- Alternative: public serve — rejected (needs session for caps + abuse control).

**3. Brick payment = real Brique transfer (verified 2026-12-02, staging).**

- Same OIDC issuer both apps: `https://pocketid.patates.club`. Different login clients per app (correct, keep). Plus one machine client for Santa→Brique: `client_credentials` grant.
- Token: `POST {issuer}/api/oidc/token` with `grant_type=client_credentials`, `resource=https://brique.patates.club` (exact PocketID API identifier — aud), `scope="read:bricks write:bricks"`. Cache `access_token` ~1h (`expires_in=3599`). Never expose secret to browser; only server-to-server.
- Brique API (staging verified `https://brique-staging.patates.club`, prod `https://brique.patates.club`):
  - `GET /api/bricks` public → `[{color, holderId, holderName}]`
  - `POST /api/bricks/blue/seize {description, imageIds?}` → direct hold (bot becomes holder)
  - `POST /api/bricks/{red|blue}/transfer {to: userId, description, imageIds?}` → direct user-to-user transfer **without** bot holding (verified: red `3→2` transferId 8, blue `6→4` transferId 9). Use transfer for both activate (to advertiser) and release (away).
- Mapping: Brique resolves actor by token `sub` → `users.sub`; technical user `santa-bot` is auto-created as `knight` on Brique. Advertiser's Brique `userId` resolves: stored id → `GET /api/users/:identifier` with the OIDC sub (exact match incl. `dev:` subs; bearer `read:bricks`) → displayName match on holders → displayName match on transfer history. Name matching alone misses users like Alice who never held/moved a brick — by-sub is the primary path.
- Santa module `src/bricks/client.ts`: `getToken()` (cached, OTEL `brick.token`), `getHolders()`, `transferBrick(color,to,description)`, `seizeBlue(description)`; 3s timeout, fail-open to `brick_sync='pending'` + background retry job; audit `ad_events kind=brick_hold|brick_release` with `briqueTransferId`.
- Watchdog `src/bricks/watchdog.ts`: `setInterval` 5min (`WATCHDOG_INTERVAL_MS`) + hook on every ads write; `GET /api/bricks` → compare blue `holderId` vs local marketer `brique_user_id`; mismatch → clear `is_marketer` (keep `is_knight`), auto-close active campaign to `closed` (banners disappear), insert `marketer_checks` row, log warn; Brique unreachable → keep state, `briqueVerified=false`. Single-flight (mutex).
- Env: `BRICK_ENABLED`, `BRICK_API_URL` (dev `http://localhost:5173`, preprod `https://brique-staging.patates.club`, prod `https://brique.patates.club`), `BRICK_API_RESOURCE=https://brique.patates.club` (same aud everywhere — verified dev+staging), `BRICK_CLIENT_ID`, `BRICK_CLIENT_SECRET` (same PocketID service user everywhere; Arcane-managed per env, never commit).
- Red brick untouched — shown as aspirational contrast in empty state.

**4. Frontend: `public/ads.js` + `public/advertiser.html` + shape renderers.**

- `ads.js` (vanilla, `fetch` credentials same-origin): `serve('top-header')` on every logged-in view → render `#top-ad-banner` below `.site-header` (skip on `#login-prompt` visible / 401), fire impression via `IntersectionObserver`, click handler, `?noads` bypass, `prefers-reduced-motion` freezes GIF (first frame). No caps/rotation in v1 (single banner).
- Render rule: `if (creative.link) wrap = <a href target=_blank rel=noopener>` else `<div aria-label>`; `<img loading=lazy decoding=async width=1200 height=120 src=media.url alt=media.alt style="width:100%;height:100%;object-fit:fill">`, no attribution rendered (anonymous). Slot CSS: `#top-ad-banner{width:100%;height:72px} @media(min-width:640px){height:110px}`.
- Studio states (exactly one visible): `lock-knights` / `take-brick` (unlock deal + shame checkbox + confirm) / `create-campaign` (name + Create) / `studio` (library + slot assignment + stats day-table + Close). Marketer never sees `take-brick`. Slot: `#top-ad-banner` plain stretched image, no attribution (anonymous pranks); placement `<select>` fixed to `top-header`; preview box exactly 1200x120 stretched. Link validated `https:` allowlist.
- `advertiser.html` reuses `styles.css` card/head/badge patterns + `i18n.js` keys `ads.*`; studio form → dashboard with CSS sparkline (no chart lib, no CDN).
- Alternative: React component — rejected (no bundler constraint).

**5. Safety/I18n/OTEL.**

- Escaping: server trims + length checks + magic-byte media check; client `textContent` + `<img>` only (never `innerHTML`); CSP unchanged (`scriptSrc 'self'`, `imgSrc` already allows `self/data/blob/https`).
- GIF safety: cap frames/duration, freeze on reduced-motion, `loading=lazy` to avoid jank; storage cap + orphan cleanup.
- i18n: add `ads.*` keys en/fr/ga, same `data-i18n` pattern.
- OTEL: span `ads.serve` + `ads.track` with low-cardinality `placement` attr; health stays clean.

## Risks / Trade-offs

- [Prank fatigue → banner blindness] → `?noads`, kill-switch `ADS_ENABLED=false` flips serve to 204 instantly; single banner only, no animation except GIF (frozen on reduced-motion).
- [XSS / scam links] → no.opt_text overlay (image-only), alt via `textContent`, link `https:` + organiser preview, blocklist, instant pause.
- [Brick double-spend joke dispute] → single `brick_hold` per user + Brique is source of truth (`GET /api/bricks`); activating second campaign while holding shows “already shamed” and queues.
- [Brique down → ads blocked?] → fail-open: activate anyway with `brick_sync=pending`, retry in background, serve unaffected; dashboard shows `briqueVerified: false` until synced.
- [SQLite write hot spot on track] → batched inserts, per-view token dedupe, day-bucketed aggregates precomputed on read; serve stays <50ms p95.
- [Coverage gate] → new routes need vitest supertest cases; keep to thin handlers + service.

## Migration Plan

1. Land migration (additive tables + columns, no backfill needed).
2. Deploy with `ADS_ENABLED=false`, verify `mise run check` + preprod-verify read-only.
3. Flip `ADS_ENABLED=true`, seed 1 sample banner campaign (paused) for the marketer.
4. Rollback: set `ADS_ENABLED=false` (serve 204s, UI hides slots) or drop tables in down-migration; no event data touched.

## Open Questions

- Who approves? Any organiser or a fixed shame-council? Default: any authenticated user can approve in v1, tighten later.
- Brique user resolution: holder-list match vs new `by-sub` lookup — pick `by-sub` if Brique adds it, else cache holder list at activate time.
- Next placements (post-v1): `mid-feed`, `sidebar` sizes + interstitial/wishlist shapes reuse `AdMedia`/`AdLink`.
