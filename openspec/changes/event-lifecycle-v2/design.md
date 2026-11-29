# Design: event-lifecycle-v2

## State machine
`draft (organiser-only) -> drawn (members visible)`. No `published` intermediate; publish == draw.

## AuthZ
- `requireMember`: if `status=draft` and caller != organiser → 403 (even if on roster). Organiser always passes.
- List: `organiser_id=?` sees all; others only `status=drawn` where participant.
- Roster/exclusions/profile/wishlist/directory reuse `requireMember` → draft auto-hidden.
- PATCH: organiser-only, draft or drawn. No `requireDraft`.

## Publish handler
Shared `doPublish(sqlite, id)`: load participants + exclusions, `solveDraw`, txn `UPDATE status=drawn WHERE status=draft` + inserts. Both `POST .../publish` and legacy `POST .../draw` call it. `409 already_drawn` on double, `422 draw_impossible` with counts.

## UI mapping
- index: organiser sees drafts (gold badge) + drawn; members see drawn only (backend filtered).
- event detail: `isDraft && isOrganiser` shows edit/roster/invite/exclusions/publish; `isDraft && !isOrganiser` impossible (403 → not-authorized message). Draw section replaced by publish card with validity hint. Edit stays visible on drawn for organiser.
- No assignment leak: directory query unchanged.
