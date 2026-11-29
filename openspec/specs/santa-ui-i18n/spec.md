# Santa UI i18n Specification

## Purpose

The minimal UI supports English, French, and Irish (Gaeilge) with the system
language prevailing by default and a footer control to override it. The API
stays language-agnostic: it returns stable error codes and the UI translates.

## Requirements

### Requirement: Supported locales

The UI SHALL render in English (`en`), French (`fr`), and Irish (`ga`) with
English as the fallback for unknown locales and missing keys.

#### Scenario: Unknown system language falls back to English

- **WHEN** none of `navigator.languages` normalizes to `en`, `fr`, or `ga`
- **THEN** the UI renders English strings.

### Requirement: System language prevails, stored choice wins

The UI SHALL resolve the locale as the stored override when present, otherwise
from the browser/system language (`navigator.languages`), and SHALL set
`<html lang>` accordingly.

#### Scenario: First visit follows the browser language

- **WHEN** no locale is stored and the browser reports `fr-FR, fr`
- **THEN** the UI renders French and `<html lang>` is `fr`.

#### Scenario: Stored override beats the browser language

- **WHEN** the stored locale is `ga` and the browser reports French
- **THEN** the UI renders Irish.

### Requirement: Footer language switcher on every page

Every page SHALL offer an `English | Français | Gaeilge` switcher in the
footer that persists the choice and re-renders the page in that locale.

#### Scenario: User changes language from the footer

- **WHEN** the user picks `Français` in the footer switcher
- **THEN** the choice is stored, the page reloads, and the UI renders French.

### Requirement: Full UI coverage, no new dependencies

All user-facing UI strings (static markup, dynamic messages, validation
errors, address placeholders/hints, country names) SHALL be translated via the
same-origin `i18n.js` dictionary with no added dependencies.

#### Scenario: Dynamic error shown in the active locale

- **WHEN** the wishlist save fails while the locale is French
- **THEN** the inline error reads the French translation of the API error code.

#### Scenario: Address assist follows the locale

- **WHEN** the locale is Irish and the profile country is Ireland
- **THEN** street/city/postal placeholders and hints render the Irish wording,
  and validation messages are Irish.

### Requirement: Language-agnostic API contract

The API SHALL NOT return translated strings; it keeps returning stable error
codes (`validation_error`, `not_drawn`, …) and raw field values.

#### Scenario: Backend response is locale-independent

- **WHEN** the same failing request is issued under `en` and `fr` UIs
- **THEN** both responses carry the identical error code payload.
