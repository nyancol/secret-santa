# Spec Delta: Santa UI i18n

## MODIFIED Requirements

### Requirement: Full UI coverage, no new dependencies

All user-facing UI strings (static markup, dynamic messages, validation
errors, address placeholders/hints, country names) SHALL be translated via the
same-origin `i18n.js` dictionary with no added dependencies. This coverage SHALL extend to all `feedback.*` strings in `en`, `fr`, and `ga`.

#### Scenario: Dynamic error shown in the active locale

- **WHEN** the wishlist save fails while the locale is French
- **THEN** the inline error reads the French translation of the API error code.

#### Scenario: Address assist follows the locale

- **WHEN** the locale is Irish and the profile country is Ireland
- **THEN** street/city/postal placeholders and hints render the Irish wording,
  and validation messages are Irish.

#### Scenario: Feedback dialog follows the active locale

- **WHEN** the locale is French and the user opens feedback
- **THEN** the toggle, labels, validation messages, success and error states render the French `feedback.*` wording.

#### Scenario: Missing feedback key falls back to English

- **WHEN** a `feedback.*` key is missing in the active locale
- **THEN** the UI renders the English string.

### Requirement: Language-agnostic API contract

The API SHALL NOT return translated strings; it keeps returning stable error codes (`validation_error`, `not_drawn`, …) and raw field values. `POST /api/v1/feedback` SHALL follow the same contract, including `rate_limited` and `internal_error`.

#### Scenario: Backend response is locale-independent

- **WHEN** the same failing request is issued under `en` and `fr` UIs
- **THEN** both responses carry the identical error code payload.

#### Scenario: Feedback errors are locale-independent

- **WHEN** the same failing feedback request is issued under `en` and `fr` UIs
- **THEN** both responses carry the identical error code payload and each UI translates locally.
