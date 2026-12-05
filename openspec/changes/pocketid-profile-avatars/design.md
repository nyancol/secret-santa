# Design

## Where the picture comes from

PocketID's built-in OIDC claim policy releases `picture` for the `profile` scope in the
ID token (verified in pocket-id source: `backend/internal/claimmappingpolicy/bootstrap.go`
maps the user-field picture to `{baseURL}/api/users/{userId}/profile-picture.png`).
The app already requests `openid profile email groups`, so the claim is present at no
extra config cost. The PocketID profile-picture endpoint is public
(`authz.Public` in pocket-id's route table), so the browser can load it directly in an
`<img>` — no token, no proxy.

## Store the URL, not the bytes

Fetching and storing image bytes would grow SQLite rows, add a sync job, and lose the
provider's own updates. Storing the URL keeps the provider as source of truth (mirroring
how `displayName`/`email` are already persisted on every login) and costs one nullable
TEXT column. Trade-off accepted: the URL is rewritten only at login, so an admin-updated
picture appears on the next login of that user — same freshness contract as
`displayName`.

## Cleaning, not trusting

The claim is provider-controlled data rendered as an `<img src>` in our pages. The
persisted value is validated (`cleanPictureUrl` in `src/auth/users.ts`): string, trimmed,
≤ 2048 chars, `http:`/`https:` scheme only, no userinfo component (credentials would
end up baked into page markup). Non-URLs, `javascript:`, `data:` and friends
store as `null` → the UI keeps the initials fallback. (CSP already restricts `img-src`
to `'self' data: blob: https:` — `http:` images are browser-blocked in prod, which the
frontend load-error fallback also absorbs.)

Privacy: `avatarUrl` URLs contain PocketID's public user id, not our `sub`, and the
picture endpoint is public by design in PocketID. The invite picker already exposes
`displayName` to any authenticated user; `avatarUrl` leaks nothing further.

## Rendering pattern: overlay on the existing avatar shell

All avatars today are initials spans/divs with the same `.avatar` shell (circle, border).
Instead of branching the DOM, the image is layered *inside* the same shell:

- the shell keeps its initials text (the fallback is always there),
- an `img.avatar-img` is positioned `absolute; inset: 0` and `object-fit: cover`,
- `on error` the `img` is removed → the initials show again (covers 404, offline,
  mixed-content blocks; no broken-image icon),
- `overflow: hidden` on the shell clips the image to the rounded shape.

No new states, no text-node swapping, no race between load/error: the initials are the
baseline and the picture is a cover layer. `alt=""` + `loading="lazy"` +
`referrerPolicy="no-referrer"` on every avatar image (the shell already carries the
accessible name; directory shells keep `role="img"` + `aria-label`).

## Semantics table

| Input                              | Stored `avatar_url`      |
| ---------------------------------- | ------------------------ |
| OIDC callback, claim is `https://…`| cleaned URL              |
| OIDC callback, claim missing/other | `null` (provider truth)  |
| Dev login with `picture`           | cleaned URL              |
| Dev login without `picture`        | untouched (dev stub)     |

## Out of scope

- Uploading/choosing pictures in this app (PocketID owns the picture).
- Proxying the image through the backend (would add cache/SSRF surface for no benefit —
  the URL is already public and browser-reachable).
- Non-OIDC providers' exotic claim shapes (e.g. base64 data URIs) — stored as `null`,
  initials fallback.
