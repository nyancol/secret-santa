# Secret Santa UI — Design System (Stitch Evergreen Refresh)

Source: Stitch designs were extracted to `.stitch/santa/*.html` (local-only drafts, removed from git; screen map + tokens below are the preserved record).
The active theme is **Deep Evergreen & Warm Paper** (Stitch design system
`Secret Santa — Design System`, manifest tokens updated 2026-11-29).
Constraint: **no CDN** — no Tailwind CDN, no Google Fonts CDN. CSP in
`src/security.ts` stays `fontSrc 'self' data:`. Fonts are self-hosted via
`@font-face` stubs in `public/styles.css` expecting `public/fonts/`.

## Desktop screen map (Stitch node IDs)

| Screen                                               | Node ID                   | File                                           |
| ---------------------------------------------------- | ------------------------- | ---------------------------------------------- |
| My Events                                            | node_3915983707366384540  | `.stitch/santa/node_3915983707366384540.html`  |
| My Events (Evergreen, current)                       | node_10302387348748514189 | `.stitch/santa/node_10302387348748514189.html` |
| My Events (Mint option)                              | node_9299155552848961165  | `.stitch/santa/node_9299155552848961165.html`  |
| Login                                                | node_10035646620096001824 | `.stitch/santa/node_10035646620096001824.html` |
| Event Detail                                         | node_12382342225809790782 | `.stitch/santa/node_12382342225809790782.html` |
| Edit&Delete                                          | node_16162220815050422316 | `.stitch/santa/node_16162220815050422316.html` |
| Roster                                               | node_1592755171458612866  | `.stitch/santa/node_1592755171458612866.html`  |
| Exclusions                                           | node_754675038449906752   | `.stitch/santa/node_754675038449906752.html`   |
| Draw                                                 | node_5221450835637765169  | `.stitch/santa/node_5221450835637765169.html`  |
| Giftee                                               | node_18363411795532262200 | `.stitch/santa/node_18363411795532262200.html` |
| Profile                                              | node_8140663883209941872  | `.stitch/santa/node_8140663883209941872.html`  |
| Wishlist                                             | node_15387620173587291239 | `.stitch/santa/node_15387620173587291239.html` |
| Directory (participants/wishlists/shipping, current) | node_3295501105018041314  | `.stitch/santa/node_3295501105018041314.html`  |
| Directory (mobile)                                   | node_2523083559760702465  | `.stitch/santa/node_2523083559760702465.html`  |
| Directory (legacy)                                   | node_1849584804507569251  | `.stitch/santa/node_1849584804507569251.html`  |
| Marketing Studio (current)                           | node_9158332669299308241  | project `7496089910055259337`                  |
| Marketing Studio (Mobile, current)                   | node_10512290372952813029 | project `7496089910055259337`                  |

## Tokens (from Stitch tailwind.config)

### Color

| Token                   | Hex       | Usage                                                |
| ----------------------- | --------- | ---------------------------------------------------- |
| `background`            | `#FAF6E9` | Page background (warm paper)                         |
| `surface`               | `#FFFFFF` | Cards, header inputs, event rows                     |
| `surface-container-low` | `#FBEBB2` | Tertiary cream: draft pills, row hover, list rows    |
| `surface-container`     | `#F2E2AA` | Warm sand fill, avatar bg                            |
| `primary`               | `#1D5C3A` | Deep evergreen: header bar, headings, organiser fill |
| `on-primary`            | `#FFFFFF` | Text on primary                                      |
| `primary-container`     | `#D6F0DF` | Mint tint: drawn badge fill                          |
| `on-primary-container`  | `#103B24` | Text on mint tint                                    |
| `secondary`             | `#EC635E` | Party coral: primary pill CTAs (logout, create)      |
| `on-secondary`          | `#410004` | Text on coral                                        |
| `error`                 | `#BA1A1A` | `banner-error` border, `[role="alert"]` marker       |
| `gold-detail`           | `#C8B986` | Muted gold accents, info banner border               |
| `gold-container`        | `#FBEBB2` | `banner-info`, draft-adjacent fills                  |
| `on-surface`            | `#16241B` | Body text, headings                                  |
| `on-surface-variant`    | `#47574C` | Hints, secondary text, `.hint`, chevrons             |
| `outline`               | `#96A399` | Input borders                                        |
| `outline-variant`       | `#D3DCD5` | Card borders, inner dividers, list separators        |
| Drawn success tint      | `#D6F0DF` | Drawn badge fill (mint)                              |
| Drawn success text      | `#103B24` | Drawn badge text                                     |
| Error tint              | `#FFDAD6` | `banner-error`/`banner-warn` background              |
| Error text              | `#410002` | `banner-error`/`banner-warn` text                    |
| Amber text              | `#221B00` | Text on gold-container                               |

CSS variables live on `:root` in `public/styles.css` (`--background`,
`--surface`, `--surface-container-low`, `--surface-container`,
`--surface-container-high`, `--primary`, `--on-primary`,
`--primary-container`, `--on-primary-container`, `--secondary`,
`--on-secondary`, `--secondary-container`, `--tertiary`, `--on-tertiary`,
`--error`, `--error-container`, `--error-text`, `--success-container`,
`--gold-detail`, `--gold-container`, `--on-gold-container`,
`--on-surface`, `--on-surface-variant`, `--outline`, `--outline-variant`,
`--radius-sm: 4px`, `--radius-md: 12px`, `--radius-pill: 9999px`).
`public/index.html` and `public/event.html` keep page-scoped inline `:root`
overrides with the same values plus component rules.

### Radius

- `4px` — inputs, small buttons, banners.
- `12px` — cards (`.card`).
- `9999px` — pills (`.badge*`, `.avatar`, `.btn-primary`, `#logout-btn`).

### Typography

- Display: `Gelasio`, system serif fallback (`Georgia, "Times New Roman", serif`).
  Used for `h1`/`h2`, `.site-header nav a`, `#event-name`.
- Body: `Lato`, system sans fallback
  (`system-ui, -apple-system, "Segoe UI", sans-serif`). Used for `body`,
  forms, lists.
- Self-hosted via `@font-face` (weight 400/700) expecting files under
  `public/fonts/` (`gelasio-400.woff2`, `gelasio-700.woff2`,
  `lato-400.woff2`, `lato-700.woff2`). Until the binary fonts land, the
  system fallback stacks render — no external `<link>` or `@import` allowed
  (CSP has no CDN host).

## Components

| Class                      | Style                                                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `.card`                    | `surface` bg, `12px` radius, `1px solid outline-variant`, `shadow-sm`, `1rem` padding                                   |
| `.card-head`               | Ruled card header: `border-bottom outline-variant`, title flush                                                         |
| `.badge` (base)            | Pill `9999px`, `0.8rem`, `500`, padding `0 .5rem`, outline border                                                       |
| `.badge-organiser`         | Filled evergreen: bg `primary`, text `on-primary`, border `primary`                                                     |
| `.badge-member`            | Outline: bg `surface`, text `on-surface-variant`, border `outline-variant`                                              |
| `.badge-draft`             | Cream: bg `tertiary`/`surface-container-low` (`#FBEBB2`), text `on-tertiary`, no visible border                         |
| `.badge-drawn`             | Mint fill: bg `primary-container`, text `on-primary-container`, no visible border                                       |
| `.btn-primary`             | Coral pill CTA: bg `secondary`, text `on-secondary`, radius `9999px`; `.btn-block` spans full width                     |
| `#logout-btn`              | Coral pill in deep-green header: bg `secondary`, text `on-secondary`, radius `9999px`                                   |
| `.btn-danger-outline`      | Danger outline: text/border `error`, bg `surface`; hover fills `error-container`                                        |
| `.banner-error`            | bg `error-container`, text `on-error-container`, border `error`, radius `4px`                                           |
| `.banner-success`          | bg `success-container`, text `on-primary-container`, border `primary`, radius `4px`                                     |
| `.event-row`               | Divided-list row: link flexes name + badges + `›` chevron; hover tints `tertiary` 30%                                   |
| `.wish-item`               | Single-line row: ellipsized label left; right-aligned cluster of link icon (`↗`, full-URL tooltip) + Edit/Delete        |
| `.wish-btn` (`.active`)    | Small outline action; `.active` (open edit) fills `primary-container`                                                   |
| `.wish-delete`             | Borderless `error`-red text button                                                                                      |
| `.wish-edit-form`          | Inline edit grid under top `outline-variant` rule; Save + Cancel right-aligned with the row actions                     |
| `.wish-add-wrap`           | Top-ruled container holding the full-width coral pill `#wishlist-add-btn` (opens the draft row)                         |
| `.wish-item.editing`       | New-entry draft row ("New wish") reusing `.wish-edit-form` with Save/Cancel                                             |
| `.wish-empty`              | Centered italic empty-state box                                                                                         |
| `.events-title`            | Logo + heading row: Santa doodle (64px) inline-flex with `h1`                                                           |
| `.create-wrap`             | 2-col grid: narrower card (`≤520px`) + tree column; tree overflows below the card row                                   |
| `.create-tree`             | Tree doodle, taller than the card, layered above the presents slope, base tucked into the peak pile                     |
| `.presents-slope`          | Guest-hidden pile slope (logged-in only): peak under the tree, descending left and right of it                          |
| `.split-wrap`              | 2-col grid: card (50%) + doodle visual; stacks to 1 column below `40rem`                                                |
| `.split-visual`            | Doodle `img` (evergreen strokes on transparency), capped at `26rem`                                                     |
| `.top-doodles`             | Centered doodle row below the header: flower, swiggle, flower (evergreen strokes)                                       |
| `.avatar`                  | `2rem` circle (`9999px`), bg `surface-container`, border `outline`, centered initials                                   |
| `.grid-2`                  | 2-column grid (`1fr 1fr`, `1rem` gap); collapses to 1 column ≤ `640px`                                                  |
| `.hint`                    | `0.85rem`, `on-surface-variant`                                                                                         |
| `.site-header`             | Deep-green bar: bg `primary`, text `on-primary`, sticky, hairline light border                                          |
| `.site-footer`             | Centered muted count line, top border `outline-variant`                                                                 |
| `.github-link`             | Inline GitHub icon link under the footer line (`1.25rem` mark, `on-surface-variant`, hover `primary`)                   |
| `.badge-count-soft`        | Soft numeric pill: bg `surface-container`, text `on-surface` (directory headcount)                                      |
| `.badge-organiser-outline` | Outline organiser pill: bg `surface`, text/border `primary`                                                             |
| `.avatar-lg` + variant     | 2.75rem initial avatars cycling mint/warm/berry fills (`primary/gold/secondary-container`)                              |
| `.dir-card`                | Participant card: header (avatar+name+subtitle+role) + ruled shipping + wishlist blocks (gold bullets + `↗` link icons) |
| `.dir-toggle`              | Text button expanding long wishlists (`+N more` / `Show less`)                                                          |

## Base / legacy selectors (must keep working)

`body`, `.site-header`, `#session`, `#dev-login-form`, `form`, `label`,
`input`/`select`/`button`, `.badge`, `[role="alert"]`, `[role="status"]`,
`.hint`, `dl`/`dt`/`dd`, `.event-row a`, `#logout-btn`, and every `id` referenced by `public/index.html`
(`#session #login-prompt #events-section #events-error #empty-state
#event-list #create-form #create-error #site-stats`) and `public/event.html`
(`#session #login-prompt #event-section #event-error #event-name #event-facts
#edit-section #edit-form #edit-error #delete-section #delete-btn #delete-error
#roster-section #roster-list #invite-block #invite-search-form #invite-results
#invite-error #exclusions-section #exclusions-list #exclusion-form
#exclusion-error #draw-section #draw-btn #draw-error #giftee-section
#giftee-text #profile-section #profile-form #profile-status #profile-error
#wishlist-section #wishlist-list #wishlist-add-btn #wishlist-error
#directory-section #directory-count #directory-error #directory-list`).

## Responsive

`@media (max-width: 640px)`: `.grid-2` → single column; `body` padding
shrinks; `.site-header` wraps; `dl` → single column; `#session` full-width
row. No framework, no CDN, no external `@import`/`url(http`.

### Phone visuals (≤900px / ≤640px)

Desktop doodles are kept on phones in compact form instead of `display: none`:

- `public/index.html` — login adds a mobile-only `.login-doodles` row
  (flower + swiggle + flower, 26px) below the tagline; the guest footer
  presents stay desktop-only. Logged-in `create-wrap` stacks to one column
  with the tree on top (`148px`, overlapping `-18px`) followed by a tidy
  trio of presents (`sp6–sp8`, 72–96px); the full 8-pile slope stays
  desktop-only. Brand logo shrinks to `132px`, events logo to `44px`.
  The audio toggle (`#music-toggle`, Feather-style inline SVG speaker icons,
  circular outlined button, mint fill while playing) always stays
  in the header next to the brand — including phone widths — so the music
  can be muted quickly. Music is enabled by default (autoplay attempted on
  load, resumed on first gesture if the browser blocks it); each click
  advances normal → muted → metal → normal, and metal mode is always
  musical (entering or leaving it unmutes). Phone logout is a circular
  coral icon-only `#logout-btn`
  (accessible name kept via `aria-label`; door/arrow glyph per the mobile
  mockup); desktop keeps the text pill.
  Knights get a `#marketing-section` page card ("Marketing management" +
  coral "Open Marketing →" CTA, matching the Studio Save pill) instead of a header button.
- `public/event.html` — `.top-doodles` shrink to `28px`/`19px` with `1rem`
  gap; `.split-visual img` cap at `11rem` centered; a mobile-only
  `.section-divider` (flower + `swiggle_2` + flower, 26px/20px) closes the
  wishlist block; `.anchor-nav` becomes a swipeable single row
  (`nowrap` + `overflow-x: auto`, `0.5rem` pill padding); hero `h1` uses
  `clamp(1.5rem, 7vw, 2rem)`; directory cards pad to `1rem`.
- `public/styles.css` — phone header tightens (`0.85rem` padding, `1.05rem`
  brand), logout/session buttons hit `2.5rem` min-height, event rows pad to
  `0.85rem 0.9rem` with `1rem` names.
