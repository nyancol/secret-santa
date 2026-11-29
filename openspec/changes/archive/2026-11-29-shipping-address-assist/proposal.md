# Proposal

## Why

Filing a shipping address is error-prone free text today. French and Irish addresses fail silently (wrong postal/Eircode shape, typos in city), causing failed gift delivery. Assisted entry with suggestions + validation fixes this at the source.

## What Changes

- Add same-origin `GET /api/v1/addresses/suggest?q=&country=&limit=` proxy: BAN (`api-adresse.data.gouv.fr`) for France, Photon (`photon.komoot.io`) for Ireland/other, with 60s cache, 4s upstream timeout, empty-array degradation.
- Validate `PUT /api/v1/events/:id/profile` address fields server-side: FR postal `^\d{5}$`, IE Eircode `^[A-Z0-9]{3}\s?[A-Z0-9]{4}$` (+ letter+digit), other 3–12 chars; return `422 { error: validation_error, details }` on mismatch.
- Enhance `event.html` profile form: street, city, postal code, country (+ notes; no address line 2, no recipient name, no phone), country `<select>` (France/Ireland + common + Other), autocomplete comboboxes on both street and city with listbox suggestions, selection-required validation on street/city with outage fallback, per-field errors, FR/IE placeholders and hints (`public/address.js`).
- No new deps, no CDN, no CSP change (`connect-src 'self'` preserved — browser only calls same-origin).

## Capabilities

### New Capabilities

- `shipping-address-assist`: assisted shipping-address entry — suggest on street and city (BAN/Photon via proxy) + validate (FR/IE postal rules) + autofill remaining fields. Scope is street, city, postal code, country; address line 2 and recipient name are out of scope.

### Modified Capabilities

None — existing `santa-profiles` / `santa-ui-participation` behavior is extended, not redefined; this change owns the new assist contract.

## Impact

- Affected: `src/addresses/*` (new), `src/profiles/routes.ts`, `src/app.ts`, `public/event.html`, `public/event.js`, `public/address.js` (new), `tests/addresses.test.ts`.
- APIs: new `GET /api/v1/addresses/suggest` (auth-required, rate-limited); `PUT .../profile` may now `422` on bad FR/IE postal codes.
- External: BAN + Photon over HTTPS server-side only; graceful empty on outage; no keys, no billing.
