# Proposal: event-lifecycle-v2

## Why
Organiser needs a private draft phase: build title/details + roster + exclusions, validate a valid draw exists, then publish. Members only ever see the event after matches exist. Post-publish roster/exclusions are frozen; title/details stay editable.

## What Changes
- `draft` = organiser-only (invisible to members). `drawn` = visible to participants.
- New `POST /api/v1/events/:id/publish` = validate ≥2 + solver + create assignments + flip to `drawn`. `422 draw_impossible` stays in draft. `POST .../draw` kept as alias.
- `GET /events` filters drafts for non-organisers; all draft sub-resources 403 for non-organiser via `requireMember`.
- `PATCH /events/:id` relaxed: organiser can edit name/description/budget/dates in both draft and drawn.
- UI: draft wizard with live validity + single Publish & draw button; remove standalone Draw; member view drawn-only.
