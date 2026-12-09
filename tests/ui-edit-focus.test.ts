// Focus management for the inline edit forms in the unified participant card.
//
// Contract: opening an edit form moves focus into it (after insertion —
// focus() is a no-op on detached nodes), while plain refresh() re-renders
// never steal focus into the editor (the focusEdit guard on the open path
// only). A later refactor dropping that guard would re-focus the editor on
// every background refresh; these tests pin both sides, for the wishlist
// item editor and the profile address form alike.
// @vitest-environment happy-dom
import { readFile } from "node:fs/promises";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { renderWishlist } from "../public/event/wishlist.js";
import { onProfileEdit, renderProfile } from "../public/event/profile.js";
import { state } from "../public/event/state.js";

const appJs = await readFile(path.join(import.meta.dirname, "..", "public", "app.js"), "utf8");

beforeAll(() => {
  window.eval(appJs); // defines window.SantaApp (el/clear/setAlert)
});

beforeEach(() => {
  state.wishlist = [];
  state.wishlistEditingId = null;
  state.wishlistAdding = false;
  state.profileEditing = false;
  state.profilePrefilled = true;
  state.directory = [];
  state.eventId = "ev1";
});

describe("wishlist item edit focus", () => {
  const WISH_BODY = `<section id="wishlist-section"></section>
    <ol id="wishlist-list"></ol>
    <button id="wishlist-add-btn"></button>
    <p id="wishlist-error" role="alert" hidden></p>`;

  it("moves focus into the edit form when Edit is clicked", () => {
    document.body.innerHTML = WISH_BODY;
    state.wishlist = [{ id: "w1", label: "Socks", url: null }];
    renderWishlist(async () => {});
    document.querySelector<HTMLButtonElement>(".wish-btn")!.click();
    const active = document.activeElement as HTMLElement | null;
    expect(active?.tagName).toBe("INPUT");
    expect(active?.getAttribute("name")).toBe("label");
    expect(active?.closest(".wish-edit-form")).not.toBeNull();
  });

  it("does not steal focus on plain refresh() re-renders", () => {
    document.body.innerHTML = WISH_BODY;
    state.wishlist = [{ id: "w1", label: "Socks", url: null }];
    renderWishlist(async () => {});
    document.querySelector<HTMLButtonElement>(".wish-btn")!.click();
    expect((document.activeElement as HTMLElement)?.getAttribute("name")).toBe("label");
    // Background re-render with the edit still open: the focused node is
    // rebuilt, and the guard must NOT re-focus the new editor.
    renderWishlist(async () => {});
    const newInput = document.querySelector<HTMLInputElement>(".wish-edit-form input[name=label]");
    expect(newInput).not.toBeNull();
    expect(document.activeElement).not.toBe(newInput);
  });
});

describe("profile address edit focus", () => {
  it("moves focus to the street field when the edit form opens", () => {
    document.body.innerHTML = `<section id="profile-section">
      <div id="profile-view" hidden></div>
      <form id="profile-form">
        <input name="addressLine1" />
        <input name="city" />
        <input name="postalCode" />
        <select name="country"></select>
        <input name="notes" />
        <button id="profile-cancel-btn" hidden></button>
      </form>
      <button id="profile-edit-btn"></button>
      <p id="profile-status" role="status" hidden></p>
      <p id="profile-error" role="alert" hidden></p>
    </section>`;
    renderProfile(); // no stored profile → the form is open from the start
    onProfileEdit();
    const active = document.activeElement as HTMLElement | null;
    expect(active?.tagName).toBe("INPUT");
    expect(active?.getAttribute("name")).toBe("addressLine1");
  });
});
