# Tasks

## 1. Backend suggest + validation

- [x] 1.1 Implement `src/addresses/validation.ts` + `src/addresses/routes.ts` (BAN/Photon, cache, timeout) and verify `tests/addresses.test.ts` suggest cases pass
- [x] 1.2 Enforce validation in `PUT .../profile` with `422 details` and verify bad FR/IE postals 422, valid FR/IE 200

## 2. Frontend assist

- [x] 2.1 Add `public/address.js` (normalize/validate/suggest) + enhanced `event.html` profile form and verify placeholders/hints switch by country
- [x] 2.2 Wire combobox suggestions + autofill + inline errors in `public/event.js` and verify keyboard/blur/save-block behavior manually
- [x] 2.3 Extend autocomplete to city (in addition to street) and remove address line 2 and recipient name from the form, and verify both inputs suggest + autofill
- [x] 2.4 Enforce suggestion selection for street/city (block free-text save, clear selection on edit, outage fallback) and verify blocked + fallback saves
- [x] 2.5 Scope street suggestions to the entered city (empty city searches country-wide) and verify scoped + unscoped fetches
- [x] 2.6 Fix city picks filling street with the city name (address-typed results only) and remove phone from the form, and verify mapping tests + suite green

## 3. Verification

- [x] 3.1 Run full suite + typecheck + lint + format and verify all green
- [x] 3.2 Re-run full suite + typecheck + lint + format after the city-autocomplete and field-removal delta and verify all green
