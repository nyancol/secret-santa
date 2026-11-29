# Shipping Address Assist Specification

## Purpose

Helps participants file a deliverable shipping address with street and city autocomplete plus French/Irish validation. The form collects street, city, postal code and country only — no address line 2, no recipient name, no phone.

## Requirements

### Requirement: Address suggestions via same-origin proxy

The system SHALL offer address suggestions from BAN for France and Photon for Ireland/other through `GET /api/v1/addresses/suggest`.

#### Scenario: French street suggestion

- **WHEN** an authenticated member GETs `/api/v1/addresses/suggest?q=10 rue de la paix&country=France`
- **THEN** the response is 200 with suggestions carrying street, city, postal code `75002`, country `France`, source `ban`.

#### Scenario: Irish street suggestion

- **WHEN** an authenticated member GETs `/api/v1/addresses/suggest?q=grafton&country=Ireland`
- **THEN** the response is 200 with Photon suggestions filtered to Ireland, each with street, city, postal code and country.

#### Scenario: Short query and provider outage degrade gracefully

- **WHEN** the query is under 3 characters or BAN/Photon is unreachable
- **THEN** the response is 200 with an empty suggestions list.

### Requirement: French and Irish postal validation

The system SHALL validate postal codes on profile upsert and reject invalid FR/IE shapes with `422 validation_error`.

#### Scenario: Bad French postal rejected

- **WHEN** a participant PUTs a profile with country `France` and postal `ABC`
- **THEN** the response is 422 with `details.postalCode` mentioning 5 digits.

#### Scenario: Valid French and Irish addresses accepted

- **WHEN** a participant PUTs `10 Rue de la Paix / Paris / 75002 / France` or `10 Grafton Street / Dublin / D02 X285 / Ireland`
- **THEN** the response is 200 with the stored profile.

#### Scenario: Bad Eircode rejected

- **WHEN** a participant PUTs country `Ireland` with postal `12`
- **THEN** the response is 422 with `details.postalCode` mentioning Eircode.

### Requirement: Assisted profile form

The UI SHALL render street, city, postal code and country with suggestions on both street and city, autofill, and inline validation. The form SHALL NOT include address line 2, recipient name, or phone. Street and city SHALL be selected from offered suggestions; free-text values SHALL NOT validate. Suggestion lists SHALL prefer entries that carry the field being filled, and picking a city SHALL never fill street with the city name.

#### Scenario: Street suggestion autofills the form

- **WHEN** the user types 3+ characters in street, sees recommendations, and picks one
- **THEN** the form marks street as selected and fills city, postal code and country while keeping the picked street editable only through re-selection.

#### Scenario: City suggestion autofills the form

- **WHEN** the user types 3+ characters in city, sees recommendations, and picks one
- **THEN** the form marks city as selected and fills street, postal code and country while keeping the picked city editable only through re-selection.

#### Scenario: Street suggestions scoped to the entered city

- **WHEN** the city field already holds a city and the user types 3+ characters in street
- **THEN** street suggestions are scoped to that city only.

#### Scenario: Empty city searches the whole country

- **WHEN** the city field is empty and the user types 3+ characters in street
- **THEN** street suggestions may span the whole country.

#### Scenario: City pick leaves street empty

- **WHEN** the user picks a city-level suggestion in the city field
- **THEN** street stays empty (unless the suggestion carries a street address) and only city, postal code and country fill in.

#### Scenario: Unselected street or city blocks save

- **WHEN** street or city holds a typed value that was not picked from the recommendations and the user saves
- **THEN** the UI shows a per-field error such as "Pick a suggested street/city" and does not PUT.

#### Scenario: Editing a selection clears it

- **WHEN** the user edits street or city after picking a suggestion
- **THEN** that field becomes unselected and save is blocked until a suggestion is picked again.

#### Scenario: Provider outage fallback

- **WHEN** BAN/Photon returns zero suggestions for both street and city due to outage or short query handling
- **THEN** the UI allows free-text save subject to format validation and surfaces a notice that suggestions were unavailable.

#### Scenario: Inline validation blocks save

- **WHEN** the form holds an invalid postal code for the selected country and the user saves
- **THEN** the UI shows a per-field error and does not PUT.
