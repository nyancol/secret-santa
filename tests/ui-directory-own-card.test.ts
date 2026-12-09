// Unified participant card: the viewer's own sub-card (static skeleton hosting
// the live address + wishlist edit forms) is moved into participant order by
// renderDirectory while everyone else renders read-only.
//
// The skeleton lives in event.html; here it is re-created inline so the module
// under test sees the same ids it resolves (same approach as
// ui-wishlist-expander.test.ts). state.me guards the self lookup — render
// must not crash before it is set (login flow) and must not duplicate the
// skeleton across re-renders.
// @vitest-environment happy-dom
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { renderDirectory } from "../public/event/directory.js";
import { state } from "../public/event/state.js";

const appJs = await readFile(path.join(import.meta.dirname, "..", "public", "app.js"), "utf8");

const SKELETON = `<ul id="directory-list">
  <li id="dir-own-card" class="dir-card" hidden>
    <div class="dir-head">
      <div class="dir-id">
        <div id="dir-own-avatar" class="avatar avatar-lg" role="img"></div>
        <div><h3 id="dir-own-name" class="dir-name"></h3></div>
        <span class="badge badge-drawn" data-i18n="directory.you">You</span>
      </div>
      <span id="dir-own-organiser" class="badge-organiser-outline" hidden>organiser</span>
    </div>
  </li>
</ul>`;

function seed() {
  state.me = { id: "u-me", displayName: "Me Myself" };
  state.event = { organiserId: "u-me" };
  state.directory = [
    { userId: "u-a", displayName: "Alice", profile: {}, wishlist: [] },
    { userId: "u-me", displayName: "Me Myself", profile: {}, wishlist: [] },
    { userId: "u-b", displayName: "Bob", profile: {}, wishlist: [] },
  ];
}

beforeAll(() => {
  window.eval(appJs); // defines window.SantaApp (el/clear/overlayAvatarImage)
});

beforeEach(() => {
  state.directory = [];
  state.me = null;
  state.event = null;
});

describe("directory own participant sub-card", () => {
  it("inserts the own skeleton at the self index and skips the read-only copy", () => {
    document.body.innerHTML = SKELETON;
    seed();
    renderDirectory();
    const list = document.getElementById("directory-list") as HTMLElement;
    const cards = Array.from(list.querySelectorAll(":scope > li"));
    expect(cards).toHaveLength(3);
    expect(cards[0].querySelector(".dir-name")?.textContent).toBe("Alice");
    expect(cards[1].id).toBe("dir-own-card");
    expect(cards[2].querySelector(".dir-name")?.textContent).toBe("Bob");
    // Own card is live (unhidden, head filled) and carries no duplicate.
    expect((cards[1] as HTMLElement).hidden).toBe(false);
    expect(cards[1].querySelector("#dir-own-name")?.textContent).toBe("Me Myself");
    expect(document.getElementById("dir-own-organiser")?.hidden).toBe(false);
  });

  it("keeps the wired skeleton node across re-renders (no duplicates)", () => {
    document.body.innerHTML = SKELETON;
    seed();
    renderDirectory();
    const before = document.getElementById("dir-own-card");
    renderDirectory();
    expect(document.getElementById("dir-own-card")).toBe(before);
    expect(document.querySelectorAll("#dir-own-card")).toHaveLength(1);
    expect(document.querySelectorAll("#profile-form")).toHaveLength(0); // head-only skeleton here
  });

  it("renders without state.me (no crash; own card appended last)", () => {
    document.body.innerHTML = SKELETON;
    state.directory = [
      { userId: "u-a", displayName: "Alice", profile: {}, wishlist: [] },
      { userId: "u-b", displayName: "Bob", profile: {}, wishlist: [] },
    ];
    renderDirectory();
    const cards = document.querySelectorAll("#directory-list > li");
    expect(cards).toHaveLength(3);
    expect((cards[2] as HTMLElement).id).toBe("dir-own-card");
  });
});
