// Directory wishlist expander (the "+N de plus" toggle) — regression tests.
//
// Root cause of the production bug (v0.12.1): the restyle introduced the
// author rule `.dir-wishes li { display: flex }`, which beats the UA
// stylesheet's `[hidden] { display: none }` — so the `hidden` attribute the
// render sets on rows past the preview limit had no visual effect: every
// item stayed visible, the "+N more" button showed anyway, and clicking it
// toggled an attribute the CSS ignored. The stylesheet now re-asserts
// `.dir-wishes li[hidden] { display: none }` (same pattern as
// `#profile-form[hidden]`), and these tests pin both sides of that contract:
// the JS hidden/expand behavior and the CSS hiding rule.
//
// Uses the real app.js SantaApp helpers and the real renderDirectory module
// under happy-dom; there is no SantaI18n global, so assertions use the
// English fallback strings (count semantics are identical in every locale).
// @vitest-environment happy-dom
import { readFile } from "node:fs/promises";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { renderDirectory } from "../public/event/directory.js";
import { DIR_WISH_PREVIEW } from "../public/event/shared.js";
import { state } from "../public/event/state.js";

const appJs = await readFile(path.join(import.meta.dirname, "..", "public", "app.js"), "utf8");

const wish = (label: string) => ({ id: label, label, url: undefined });

function seedDirectory(wishlistCount: number) {
  state.directory = [
    {
      userId: "schatoui",
      displayName: "schatoui",
      profile: {},
      wishlist: Array.from({ length: wishlistCount }, (_, i) => wish(`item ${i + 1}`)),
    },
  ];
}

function renderList(): HTMLElement {
  document.body.innerHTML = '<ul id="directory-list"></ul>';
  renderDirectory();
  return document.getElementById("directory-list") as HTMLElement;
}

/** All wishlist rows of the single participant card, in render order. */
function wishRows(list: HTMLElement): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>(".dir-wishes li"));
}

beforeAll(() => {
  // Defines the real window.SantaApp global (el/clear) used by the modules.
  window.eval(appJs);
});

beforeEach(() => {
  state.directory = [];
});

describe("directory wishlist expander count", () => {
  it("shows no expander when the wishlist fits the preview limit", () => {
    for (const n of [0, 1, DIR_WISH_PREVIEW]) {
      seedDirectory(n);
      const list = renderList();
      expect(list.querySelectorAll(".dir-wishes li")).toHaveLength(n);
      expect(list.querySelectorAll(".dir-toggle")).toHaveLength(0);
    }
  });

  it("labels the expander with exactly the number of collapsed rows", () => {
    for (const n of [DIR_WISH_PREVIEW + 1, 6, 9]) {
      seedDirectory(n);
      const list = renderList();
      const rows = wishRows(list);
      expect(rows).toHaveLength(n);
      const hiddenRows = rows.filter((row) => row.hasAttribute("hidden"));
      expect(hiddenRows).toHaveLength(n - DIR_WISH_PREVIEW);
      const toggle = list.querySelector<HTMLButtonElement>(".dir-toggle");
      expect(toggle).not.toBeNull();
      // Fallback string when no i18n dictionary is loaded.
      expect(toggle?.textContent).toBe(`+${n - DIR_WISH_PREVIEW} more`);
    }
  });
});

describe("directory wishlist expander behavior", () => {
  it("expands all rows on click and re-collapses on second click", () => {
    seedDirectory(6); // the reported case: 6 items → "+2 more"
    const list = renderList();
    const rows = wishRows(list);
    const toggle = list.querySelector<HTMLButtonElement>(".dir-toggle");
    expect(toggle).not.toBeNull();

    // Collapsed: first DIR_WISH_PREVIEW rows visible, the rest carry [hidden].
    rows.forEach((row, i) => expect(row.hasAttribute("hidden")).toBe(i >= DIR_WISH_PREVIEW));

    toggle?.click();
    for (const row of rows) {
      expect(row.hasAttribute("hidden")).toBe(false);
      expect(row.hidden).toBe(false);
    }
    expect(toggle?.textContent).toBe("Show less");

    toggle?.click();
    rows.forEach((row, i) => expect(row.hasAttribute("hidden")).toBe(i >= DIR_WISH_PREVIEW));
    expect(toggle?.textContent).toBe("+2 more");
  });
});

describe("directory wishlist hiding CSS", () => {
  // The production regression: an author `display` rule on the same rows
  // silently beat the UA `[hidden]` style. Tripwire for the re-asserted rule.
  it("re-asserts display:none for .dir-wishes li[hidden]", async () => {
    const eventHtml = await readFile(
      path.join(import.meta.dirname, "..", "public", "event.html"),
      "utf8",
    );
    expect(eventHtml).toMatch(/\.dir-wishes li\s*\{[^}]*display:\s*flex/);
    expect(eventHtml).toMatch(/\.dir-wishes li\[hidden\]\s*\{[^}]*display:\s*none/);
  });
});
