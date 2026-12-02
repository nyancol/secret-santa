# Spec Delta

## Purpose

Prank banner in the Secret Santa UI (v1: top banner only) and the marketer studio to create, pay with shame, and monitor.

## ADDED Requirements

### Requirement: Top banner placement (v1 only)

The UI SHALL render one `top-header` banner slot below the header on all logged-in views (never login). Source 1200×120, slot full-width × 110px desktop / 72px mobile, stretched (`object-fit: fill`); the banner carries no attribution — pranks stay anonymous; clickable iff link set. Logged-out sees no slot.

#### Scenario: Top banner on event pages

- **WHEN** a logged-in participant views `/` or `/event.html` with the single active banner campaign
- **THEN** the top-header banner shows the image stretched to the slot with no attribution label, clickable only if a link was provided.

#### Scenario: No banner when logged out

- **WHEN** a logged-out visitor views the login screen
- **THEN** no banner slot is rendered and no serve request is made.

### Requirement: Frequency caps and reduced motion

The UI SHALL show the single active banner without rotation, honour `?noads` and `prefers-reduced-motion` (freeze GIF to first frame), lazy-load the image, and never block core flows.

#### Scenario: Cap interstitial

- **WHEN** a user appends `?noads` or prefers reduced motion
- **THEN** the UI hides the banner (or freezes animation) and skips impression counting.

### Requirement: Campaign studio (conditional sections)

The UI SHALL render `/advertiser.html` in exactly one state: `lock-knights` / `take-brick` / `create-campaign` / `studio` (library + slot assignment + stats + Close). The `take-brick` state shows only the deal — take the blue brick to unlock marketer capabilities (shame checkbox + confirm → `POST /marketer/request`); it reveals neither the live campaign nor any close control, which only the marketer sees in `studio`. All strings in en/fr/ga.

#### Scenario: Take-blue-brick consent

- **WHEN** a knight without the marketer role checks the shame checkbox and confirms
- **THEN** the service user transfers blue to them, grants marketer, and swaps the container for the create-campaign state — without ever showing the previous campaign.

#### Scenario: Marketer without campaign

- **WHEN** the marketer opens the studio with no campaign yet
- **THEN** they see only a create-campaign container and button (no library, no slots, no stats).

#### Scenario: Marketer with campaign

- **WHEN** the marketer opens the studio with a campaign
- **THEN** they see library + slot assignment + stats + Close, never the take-brick container.

#### Scenario: Save goes live immediately

- **WHEN** the marketer picks a library item for `top-header` and hits Save campaign
- **THEN** the assignment persists and the live banner updates on next serve with no review step; a saved banner confirms.

### Requirement: Monitoring dashboard

The studio SHALL show the banner campaign's views + clicks aggregated by day since launch (day table + totals + CTR + daily sparkline), fun “annoyance score”, plus marketer status (holder name, since, `briqueVerified`, watchdog last-check) and a Close campaign button (banners disappear immediately). Data refreshes without full reload.

#### Scenario: View performance

- **WHEN** the marketer opens their dashboard after two days live
- **THEN** they see day-1 + day-2 views/clicks, totals, CTR, and marketer/watchdog status plus Close.

### Requirement: Moderation controls

Only the marketer SHALL see Close in their studio (confirm); the watchdog auto-closes on brick handoff. Closed banners disappear on next serve fetch.

#### Scenario: Marketer close

- **WHEN** the marketer closes the active campaign
- **THEN** it stops serving immediately and the studio shows the create-campaign state.
