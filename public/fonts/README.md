# Self-hosted display/body fonts for the hardcore metal theme

These binaries are committed directly (no git-lfs) and served same-origin
to satisfy the CSP `fontSrc 'self' data:` constraint — never a CDN.

Referenced by `@font-face` in `public/styles.css` as relative `fonts/*.woff2`
URLs (`body.metal` overrides `--font-display` / `--font-body`).

## You Murderer (`youmurderer-400.woff2`, 400 only)

- Author: Nate Piekos / Blambot Comic Fonts (NOT Typodermic — the
  "Ray Larabie" attribution in earlier discussion was wrong; the name-table
  and `font info.txt` both credit Blambot, (c) 2007).
- Source: `youmurdererbb_reg.ttf` from the freeware redistribution
  (verified name-table: `YouMurderer BB`, `Copyright (c) 2007 by Nate
Piekos. Blambot.com`), converted locally TTF → woff2.
- License (verbatim from Blambot `font info.txt`): freeware for
  **independent comic-book creation and non-profit use ONLY**. Excludes
  "mainstream" publishers without a fee, commercial non-comic production,
  and redistribution without the author's permission. Commercial licenses:
  https://www.blambot.com/license.shtml — contact studio@blambot.com.
- Fit for this repo: the Secret Santa app is a private non-profit project,
  but if it is ever used commercially, buy a Blambot license first.

## Overpass (`overpass-400.woff2`, `overpass-700.woff2`)

- Author: Delve Fonts / Adobe, commissioned via Red Hat.
- Source: official Google Fonts `fonts.gstatic.com` latin-subset woff2
  (variable font, wght axis — the same binary serves 400 and 700; the two
  `@font-face` weights select the instance). No conversion needed.
- License: SIL Open Font License 1.1 (OFL) — free for personal and
  commercial use, redistribution allowed with the license text.
  https://fonts.google.com/specimen/Overpass
