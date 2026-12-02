# Spec Delta

## Purpose

Site-wide prank advertising backend (v1: banner only): the marketer is the blue-brick holder, one banner campaign at a time, paid in shame via the Brique API.

## ADDED Requirements

### Requirement: Knight role from OIDC group (cumulative)

The system SHALL grant a cumulative `knight` role from the PocketID OIDC `groups` claim (`chovaliers` technical group name, same issuer both apps; request `groups` scope at login). Roles are cumulative: a user can be knight + marketer, knight + organiser, etc. Only knights may see the marketing interface, request marketer, or create campaigns.

#### Scenario: Knight via group

- **WHEN** a user logs in with the knights group in their OIDC claims
- **THEN** the system sets `is_knight=1` (kept on later logins without the group until explicitly revoked).

#### Scenario: Non-knight blocked

- **WHEN** a non-knight calls any ad-management API
- **THEN** the system returns 403 with `{error: knight_required}`.

### Requirement: Service-user Brique identity (no Brique login)

Users NEVER log into the Brique app for ads: the service user does all Brique reads/writes. The system SHALL resolve a knight's Brique id via the service user (stored id, else name match on holders then transfers, cached on match). Unresolvable + Brique on → 422 `brique_identity_unresolved`; Brique off → grant locally. Gates stay knight-only.

#### Scenario: No Brique login needed

- **WHEN** a knight without any Brique row calls `POST /marketer/request`
- **THEN** the service user resolves their Brique id by name and transfers blue — no Brique login is ever asked.

#### Scenario: Unresolvable identity

- **WHEN** the knight's name matches no Brique holder or transfer entry
- **THEN** the system returns 422 with `{error: brique_identity_unresolved}` and grants nothing.

### Requirement: Marketer role is the blue holder

The system SHALL support a singleton `marketer` role: exactly zero or one holder, always the current blue-brick holder per Brique `GET /api/bricks`, and always a knight (cumulative). Only the knight-marketer may create/submit/activate a campaign. Losing blue means losing marketer immediately (via watchdog) while keeping knight. Requesting marketer means taking blue (transfer/seize with attest) — the price that unlocks library, slot assignment, stats and close.

#### Scenario: Request marketer by taking blue

- **WHEN** an eligible user attests “I take the blue brick”
- **THEN** the system transfers blue to them via Brique and grants `marketer`.

#### Scenario: Non-marketer blocked

- **WHEN** a non-marketer (incl. knights without blue) POSTs a campaign
- **THEN** the system returns 403 with `{error: forbidden}`.

#### Scenario: Lose brick loses role

- **WHEN** the watchdog sees blue held by someone else
- **THEN** the system revokes `marketer` from the previous holder (knight kept) and auto-closes their active campaign so banners disappear.

### Requirement: Single active campaign

The system SHALL allow at most one `active` campaign globally. Only the knight-marketer may hold it, through `draft → pending_shame → active → closed` (`closed` covers pause/retire/reject; banners disappear on close). A second activate while one is active returns 409. When blue changes hands, the old campaign auto-closes. Each campaign holds banner creatives.

#### Scenario: Submit for shame-review

- **WHEN** the marketer submits a draft banner campaign with image, alt, and optional link
- **THEN** status becomes `pending_shame` and it is not served until approved.

#### Scenario: Auto-close on brick handoff

- **WHEN** another knight takes blue (new marketer)
- **THEN** the previous active campaign auto-closes to `closed`, banners disappear, and only the new marketer may start the next campaign.

#### Scenario: Approve campaign

- **WHEN** an approver approves the pending campaign and no other campaign is active
- **THEN** status becomes `active` and it becomes the served campaign.

#### Scenario: Second campaign blocked

- **WHEN** the marketer tries to activate while another campaign is active
- **THEN** the system returns 409 with `{error: campaign_active}`.

### Requirement: Blue-brick payment hold

The system SHALL transfer blue via Brique API on marketer request (stores hold + transfer id, grants role). Losing blue revokes the role and pauses the campaign via watchdog. Brique down → fail-open `pending_sync` with retry, ads still serve.

#### Scenario: Pay with shame

- **WHEN** an eligible user attests “I take the blue brick”
- **THEN** the system calls `POST /api/bricks/blue/transfer` (or `seize`) with their Brique user id, records hold + transfer id + timestamp, grants `marketer`, and the marketer may activate the single campaign.

#### Scenario: Release on retire

- **WHEN** the marketer closes the campaign or loses blue
- **THEN** the system clears the local hold + role, pauses the active campaign, and records history.

#### Scenario: Already holding blue

- **WHEN** a knight requests marketer while already holding blue (e.g. seized in the Brique app)
- **THEN** the system skips the transfer, grants marketer locally, and records the hold.

#### Scenario: Brique down

- **WHEN** Brique is unreachable during activate (verified contract: `client_credentials`, `resource=https://brique.patates.club`, staging `https://brique-staging.patates.club`)
- **THEN** the system marks `brick_sync=pending`, still activates, and retries in background.

### Requirement: Marketer watchdog

The system SHALL run a scheduled check (every 5 min + on every ad-management write) comparing the local marketer against Brique `GET /api/bricks` blue holder (by Brique user id). On mismatch it revokes `marketer`, pauses the active campaign (serve → 204), and notifies. Brique unreachable → keep last state, mark `briqueVerified: false`, retry next tick.

#### Scenario: Brick lost outside Santa

- **WHEN** blue is seized in the Brique UI by someone else
- **THEN** within one watchdog tick the old marketer loses the role and their campaign stops serving.

#### Scenario: Watchdog cannot reach Brique

- **WHEN** the poll fails
- **THEN** the system keeps the current marketer, sets `briqueVerified: false`, and retries.

### Requirement: Banner library (v1 only)

The system SHALL offer a marketer library: multiple images (JPEG, PNG, WebP, GIF incl. animated, ≤2MB each) with banner format (v1: single format `banner-1200x120`), alt 1..125, optional click-through URL. Library items belong to the marketer, are reusable across the campaign lifetime, and can be added/deleted anytime. Other formats are rejected with 422 `wrong_shape` until later versions.

#### Scenario: Upload to library

- **WHEN** the marketer uploads a JPG, PNG, WebP, or GIF (format `banner-1200x120`, alt, optional URL) under the size and type limits
- **THEN** the system stores it self-hosted, returns a library item, and lists it in the library.

#### Scenario: Reject oversized media

- **WHEN** an upload exceeds size or type limits
- **THEN** the system returns 422 with `{error: validation_error}` plus a machine-readable `details` code (`missing_file`, `bad_alt`, `unsupported_type{, mime}`, `file_too_large{, maxMb}`, `bad_url`, `multipart_failed`) and stores nothing — the studio maps each code to a specific message and pre-checks type/size client-side.

#### Scenario: Static vs clickable

- **WHEN** a library item has no URL
- **THEN** serving marks it `clickable: false` and click tracking rejects with 422.

### Requirement: Slot assignment (placement ↔ library)

The system SHALL let the marketer assign one library item per banner placement (v1: single slot `top-header`) within the active campaign, and change it anytime without creating a new campaign (banners update on next serve). Exactly one assignment per placement per campaign; assigning replaces the previous one. Deleting the assigned item is rejected with 409 until unassigned.

#### Scenario: Assign image to slot

- **WHEN** the marketer assigns library item A to `top-header`
- **THEN** viewers see A on next serve and stats continue under the same campaign.

#### Scenario: Swap image mid-campaign

- **WHEN** the marketer reassigns `top-header` from A to B
- **THEN** viewers see B on next serve with no campaign restart.

#### Scenario: Optional link click

- **WHEN** a viewer clicks the banner with a URL set on the assigned item
- **THEN** the system counts a click and opens the link in a new tab with `rel=noopener`; without a URL no navigation occurs.

### Requirement: Ad serving API

The system SHALL expose `GET /api/v1/ads/serve?placement=` for `placement=top-header` (only v1 placement) returning the single active campaign's slot assignment as `BannerCreative`: `libraryItemId`, `media{url,mime,w,h,alt,animated}`, `link{url}|null`, `placement: top-header`. All include `clickable`, `marketer`, `briqueVerified`, plus `viewToken`. Unknown placement → 422; no active campaign or revoked marketer → 204. Respects global kill-switch.

#### Scenario: Serve banner

- **WHEN** a logged-in viewer requests serve for `top-header` with the single active campaign and an assigned slot
- **THEN** the system returns its creative with labelled sponsored payload.

#### Scenario: Ads disabled

- **WHEN** `ADS_ENABLED=false` or no active campaign matches
- **THEN** the system returns 204 with empty body.

### Requirement: Impression and click tracking

The system SHALL expose `POST /api/v1/ads/:id/impression` and `POST /api/v1/ads/:id/click` (session-required, logged-in only) and aggregate views + clicks per day since campaign start (`byDay` from first serve to today, zero-filled). Counts are idempotent per view token, never expose per-user identity.

#### Scenario: Count view and click

- **WHEN** viewers display then click the banner
- **THEN** impression increments once and click increments once, visible in the day table.

#### Scenario: Daily breakdown

- **WHEN** the marketer opens stats three days after launch
- **THEN** they see views + clicks for day-1, day-2, day-3 since start (zero-filled, no per-user data).

### Requirement: Moderation and kill-switch

The system SHALL enforce banner checks (media type/size/dimensions, alt 1..125 required, link optional `https:`), blocklist patterns, and allow instant close by the marketer or any knight. Global `ADS_ENABLED=false` stops all serving within the deployment.

#### Scenario: Emergency close

- **WHEN** any knight closes the active campaign
- **THEN** status becomes `closed`, serving stops immediately, and the marketer sees the closed state.

#### Scenario: Reject offensive image

- **WHEN** an approver rejects a creative for its image
- **THEN** the media is quarantined from serving and the advertiser sees the reason.
