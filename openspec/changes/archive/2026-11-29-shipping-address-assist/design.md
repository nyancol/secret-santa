# Design

## Context

Same-origin UI (`public/`, no bundler, CSP `scriptSrc 'self'`, `connectSrc 'self' https:`). Session guard covers `/api/v1/*`. No keys for BAN/Photon. See proposal.md for motivation.

## Goals / Non-Goals

**Goals:**
- Offline-tolerant assist: proxy + cache + empty-array fallback, client regex mirrors server.
- FR/IE correctness without breaking existing partial profiles.

**Non-Goals:**
- No rooftop Eircode verification, no paid vendors, no stored suggestions, no CSP change.

## Decisions

- Proxy (not direct browser calls) to keep `connect-src 'self'` semantics, add rate-limit + 60s cache, hide providers.
- BAN for `FR`, Photon for `IE/other` with `countrycode === IE` post-filter; Photon chosen over Nominatim for typeahead tolerance.
- Validation is format-only when a value is present (optional fields stay optional); country normalized (`FR/IE/OTHER`) so `FR`, `France`, `IE`, `Ireland` all work.
- Frontend: vanilla `public/address.js` + combobox/listbox on both street and city in `event.js`; country `<select>` anchors validation and placeholders; form fields are street, city, postal code, country (+ notes) with no address line 2, recipient name, or phone; street/city track a picked suggestion, edits clear selection, and save requires selection unless both providers returned zero suggestions; only address-typed provider results count as streets (municipality/place names never fill street).

## Risks / Trade-offs

- [Photon relevance varies] → Mitigation: limit 5, IE filter, label fallback.
- [BAN/Photon outage] → Mitigation: 4s timeout, return `[]`, form still saves with regex validation.
- [Eircode allowlist drift] → Mitigation: shape check only, not routing-key allowlist.

## Migration Plan

Additive: new endpoint + stricter `422` only on invalid FR/IE postal shapes. Rollback by reverting `src/addresses/*` registration and validation call.
