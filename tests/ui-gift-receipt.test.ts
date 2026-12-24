// Gift receipt UI + wishlist lock + i18n key parity.
// @vitest-environment happy-dom
import path from "node:path";
import { readFile } from "node:fs/promises";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderDirectory } from "../public/event/directory.js";
import { renderWishlist } from "../public/event/wishlist.js";
import { state } from "../public/event/state.js";

const appJs = await readFile(path.join(import.meta.dirname, "..", "public", "app.js"), "utf8");

const SKELETON = `<ul id="directory-list">
  <li id="dir-own-card" class="dir-card" hidden>
    <div class="dir-head">
      <div class="dir-id">
        <div id="dir-own-avatar" class="avatar avatar-lg" role="img"></div>
        <div><h3 id="dir-own-name" class="dir-name"></h3></div>
        <span class="badge badge-drawn">You</span>
        <span id="dir-own-receipt-badge" hidden></span>
      </div>
    </div>
    <div class="dir-block" id="dir-own-receipt" hidden></div>
    <div class="dir-block">
      <section id="wishlist-section">
        <p id="wishlist-locked-note" hidden></p>
        <ol id="wishlist-list"></ol>
        <div class="wish-add-wrap">
          <button type="button" id="wishlist-add-btn">Add item</button>
        </div>
        <p id="wishlist-error" hidden></p>
      </section>
    </div>
  </li>
</ul>`;

const PHOTO = { id: "p1", url: "/api/v1/events/ev/receipts/u-me/photos/p1" };
const WISH = { id: "w1", label: "Book", url: "https://example.com/book" };

function seed(opts: { receipt?: any; withOther?: boolean } = {}) {
  state.me = { id: "u-me", displayName: "Me Myself" };
  state.eventId = "ev";
  state.event = { id: "ev", organiserId: "u-me", status: "drawn" };
  state.wishlist = [WISH];
  state.sponsoredPick = { id: "sp1", label: "Candle", url: "https://example.com/c" };
  state.directory = [
    {
      userId: "u-me",
      displayName: "Me Myself",
      profile: {},
      wishlist: [WISH],
      receipt: opts.receipt ?? null,
    },
    ...(opts.withOther
      ? [
          {
            userId: "u-bob",
            displayName: "Bob",
            profile: {},
            wishlist: [],
            receipt: {
              receivedAt: 1,
              message: "Merci Bob !",
              photos: [{ id: "p2", url: "/api/v1/events/ev/receipts/u-bob/photos/p2" }],
            },
          },
        ]
      : []),
  ];
}

function render(refresh = vi.fn()) {
  document.body.innerHTML = SKELETON;
  renderDirectory(refresh);
  renderWishlist(refresh);
  return refresh;
}

function mockFetch(handler: (url: string, init: any) => { status: number; data?: any }) {
  const calls: { url: string; init: any }[] = [];
  const fn = vi.fn(async (url: string, init: any) => {
    calls.push({ url, init });
    const { status, data } = handler(url, init);
    return {
      status,
      ok: status >= 200 && status < 300,
      text: async () => (data === undefined ? "" : JSON.stringify(data)),
      json: async () => data,
    };
  });
  (globalThis as any).fetch = fn;
  return { fn, calls };
}

beforeAll(() => {
  window.eval(appJs);
});

beforeEach(() => {
  state.directory = [];
  state.wishlist = [];
  state.sponsoredPick = null;
  state.event = null;
  state.me = null;
  state.wishlistAdding = false;
  state.wishlistEditingId = null;
  state.receiptEditingMessage = false;
});

describe("gift receipt directory UI", () => {
  it("shows the confirm button and editable wishlist before confirmation", () => {
    seed();
    render();
    const btn = document.getElementById("receipt-confirm-btn") as HTMLButtonElement;
    expect(btn).not.toBeNull();
    expect(btn.textContent).toBe("J'ai reçu mon cadeau !");
    expect(btn.classList.contains("btn-block")).toBe(true);
    expect(btn.classList.contains("btn-receipt-confirm")).toBe(true);
    expect((document.getElementById("dir-own-receipt") as HTMLElement).hidden).toBe(false);
    expect((document.getElementById("wishlist-add-btn") as HTMLElement).hidden).toBe(false);
    expect(document.querySelectorAll("#wishlist-list .wish-btn")).toHaveLength(1);
    expect(document.querySelectorAll("#wishlist-list .wish-delete")).toHaveLength(1);
    expect(document.getElementById("sponsored-pick-card")).not.toBeNull();
    expect((document.getElementById("wishlist-locked-note") as HTMLElement).hidden).toBe(true);
  });

  it("confirm click POSTs receipt and refreshes", async () => {
    seed();
    const refresh = render();
    const { calls } = mockFetch(() => ({ status: 201, data: { receivedAt: 1 } }));
    (document.getElementById("receipt-confirm-btn") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls[0].url).toBe("/api/v1/events/ev/receipt");
    expect(calls[0].init.method).toBe("POST");
  });

  it("shows message as read-only text with edit button, gallery, and locks wishlist", () => {
    seed({
      receipt: { receivedAt: 1, message: "Merci !", photos: [PHOTO] },
      withOther: true,
    });
    render();
    expect(document.getElementById("receipt-confirm-btn")).toBeNull();
    const own = document.getElementById("dir-own-receipt") as HTMLElement;
    // No "J'ai reçu mon cadeau !" pill anywhere
    expect(own.textContent).not.toContain("J'ai reçu mon cadeau !");
    expect(document.querySelector(".receipt-badge")).toBeNull();
    // Saved message renders as non-editable display text + Edit button
    expect(document.getElementById("receipt-message")).toBeNull();
    expect(own.querySelector(".receipt-text")?.textContent).toBe("Merci !");
    expect(own.querySelector(".receipt-edit-message")).not.toBeNull();
    const revertBtn = own.querySelector(".receipt-revert-btn") as HTMLButtonElement;
    expect(revertBtn.classList.contains("btn-block")).toBe(true);
    expect(revertBtn.classList.contains("btn-receipt-revert")).toBe(true);
    expect(own.querySelector("img")?.getAttribute("src")).toBe(PHOTO.url);
    expect(document.getElementById("receipt-photo-input")).not.toBeNull();

    // Wishlist muted/read-only
    const section = document.getElementById("wishlist-section") as HTMLElement;
    expect(section.classList.contains("wishlist-locked")).toBe(true);
    expect((document.getElementById("wishlist-add-btn") as HTMLElement).hidden).toBe(true);
    expect((document.getElementById("wishlist-locked-note") as HTMLElement).hidden).toBe(false);
    expect(document.querySelectorAll("#wishlist-list .wish-btn")).toHaveLength(0);
    expect(document.querySelectorAll("#wishlist-list .wish-delete")).toHaveLength(0);
    expect(document.getElementById("sponsored-pick-card")).toBeNull();

    // Other member sees message and gallery (no pill)
    const cards = document.querySelectorAll("#directory-list > li");
    expect(cards).toHaveLength(2);
    const bob = cards[1] as HTMLElement;
    expect(bob.textContent).not.toContain("J'ai reçu mon cadeau !");
    expect(bob.textContent).toContain("Merci Bob !");
    expect(bob.querySelector("img")?.getAttribute("src")).toBe(
      "/api/v1/events/ev/receipts/u-bob/photos/p2",
    );
  });

  it("edit button turns saved message into a textarea with save button", async () => {
    seed({ receipt: { receivedAt: 1, message: "Merci !", photos: [] } });
    const refresh = render();
    const editBtn = document.querySelector(".receipt-edit-message") as HTMLButtonElement;
    expect(editBtn.textContent).toBe("Edit");
    editBtn.click();
    const textarea = document.getElementById("receipt-message") as HTMLTextAreaElement;
    expect(textarea.value).toBe("Merci !");
    const saveBtn = document.querySelector(".receipt-save-message") as HTMLButtonElement;
    expect(saveBtn.textContent).toBe("✓");
    expect(saveBtn.getAttribute("aria-label")).toBe("Save message");
    textarea.value = "Merci beaucoup !";
    textarea.dispatchEvent(new Event("input"));
    expect(document.querySelector(".receipt-counter")?.textContent).toBe("16/500");
    const { calls } = mockFetch(() => ({ status: 200, data: {} }));
    (document.querySelector(".receipt-save-message") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls[0].init.method).toBe("PATCH");
    expect(JSON.parse(calls[0].init.body)).toEqual({ message: "Merci beaucoup !" });
    expect(state.receiptEditingMessage).toBe(false);
  });

  it("saves appreciation message via PATCH and shows error on failure", async () => {
    seed({ receipt: { receivedAt: 1, message: "", photos: [] } });
    const refresh = render();
    const textarea = document.getElementById("receipt-message") as HTMLTextAreaElement;
    textarea.value = "Hello";
    textarea.dispatchEvent(new Event("input"));
    const { calls } = mockFetch(() => ({ status: 200, data: {} }));
    (document.querySelector(".receipt-save-message") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls[0].url).toBe("/api/v1/events/ev/receipt");
    expect(calls[0].init.method).toBe("PATCH");
    expect(JSON.parse(calls[0].init.body)).toEqual({ message: "Hello" });

    // Error path keeps editor and shows alert
    seed({ receipt: { receivedAt: 1, message: "", photos: [] } });
    document.body.innerHTML = SKELETON;
    renderDirectory();
    renderWishlist();
    mockFetch(() => ({ status: 422, data: { error: "validation_error" } }));
    (document.querySelector(".receipt-save-message") as HTMLButtonElement).click();
    await vi.waitFor(() => {
      const alert = document
        .getElementById("dir-own-receipt")
        ?.querySelector("[role=alert]") as HTMLElement;
      expect(alert?.hidden).toBe(false);
    });
  });

  it("removes a photo via DELETE", async () => {
    seed({ receipt: { receivedAt: 1, message: "", photos: [PHOTO] } });
    const refresh = render();
    const { calls } = mockFetch(() => ({ status: 200, data: { removed: true } }));
    const rm = document.querySelector(".receipt-photo-remove") as HTMLButtonElement;
    expect(rm.textContent).toBe("×");
    expect(rm.getAttribute("aria-label")).toBe("Remove photo");
    rm.click();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls[0].url).toBe("/api/v1/events/ev/receipt/photos/p1");
    expect(calls[0].init.method).toBe("DELETE");
  });

  it("uploads a photo and rejects oversized files client-side", async () => {
    seed({ receipt: { receivedAt: 1, message: "", photos: [] } });
    const refresh = render();
    const { calls } = mockFetch(() => ({ status: 201, data: { id: "new" } }));
    const input = document.getElementById("receipt-photo-input") as HTMLInputElement;
    const small = new File(["x"], "gift.png", { type: "image/png" });
    Object.defineProperty(input, "files", { value: [small], configurable: true });
    input.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls[0].url).toBe("/api/v1/events/ev/receipt/photos");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.body).toBeInstanceOf(FormData);

    // Oversized: no fetch call, error shown
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    Object.defineProperty(input, "files", { value: [big], configurable: true });
    const before = calls.length;
    input.dispatchEvent(new Event("change"));
    await vi.waitFor(() => {
      const alert = document
        .getElementById("dir-own-receipt")
        ?.querySelector("[role=alert]") as HTMLElement;
      expect(alert?.hidden).toBe(false);
    });
    expect(calls.length).toBe(before);
  });

  it("revert asks for confirmation and DELETEs only when confirmed", async () => {
    seed({ receipt: { receivedAt: 1, message: "x", photos: [] } });
    const refresh = render();
    const { calls } = mockFetch(() => ({ status: 200, data: { removed: true } }));
    const confirmSpy = vi.fn().mockReturnValue(false);
    (window as any).confirm = confirmSpy;
    (document.querySelector(".receipt-revert-btn") as HTMLButtonElement).click();
    expect(confirmSpy).toHaveBeenCalled();
    expect(calls).toHaveLength(0);

    confirmSpy.mockReturnValue(true);
    (document.querySelector(".receipt-revert-btn") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls[0].url).toBe("/api/v1/events/ev/receipt");
    expect(calls[0].init.method).toBe("DELETE");
  });

  it("hides receipt controls before the draw and re-enables wishlist after revert state", () => {
    seed();
    (state.event as any).status = "draft";
    render();
    expect((document.getElementById("dir-own-receipt") as HTMLElement).hidden).toBe(true);

    // After revert (no receipt in state) controls are back
    seed();
    render();
    expect(document.getElementById("receipt-confirm-btn")).not.toBeNull();
    expect(document.querySelectorAll("#wishlist-list .wish-btn")).toHaveLength(1);
    expect(document.getElementById("sponsored-pick-card")).not.toBeNull();
  });
});

describe("i18n key parity for receipt strings", () => {
  it("defines identical keys in en, fr, and ga", async () => {
    const src = await readFile(path.join(import.meta.dirname, "..", "public", "i18n.js"), "utf8");
    const start = src.indexOf("const STRINGS = {");
    const body = src.slice(start);
    const localeStarts: Record<string, number> = {};
    for (const loc of ["en", "fr", "ga"]) {
      localeStarts[loc] = body.indexOf(`\n    ${loc}: {`);
    }
    const keysByLocale: Record<string, Set<string>> = {};
    const order = ["en", "fr", "ga"];
    for (let i = 0; i < order.length; i++) {
      const loc = order[i];
      const from = localeStarts[loc];
      const nextStarts = order
        .slice(i + 1)
        .map((l) => localeStarts[l])
        .filter((n) => n > from);
      const to = nextStarts.length ? Math.min(...nextStarts) : body.length;
      const block = body.slice(from, to);
      keysByLocale[loc] = new Set(
        [...block.matchAll(/\n      "?([a-zA-Z0-9_.]+)"?:/g)].map((m) => m[1]),
      );
    }
    const en = keysByLocale.en;
    for (const loc of ["fr", "ga"]) {
      const missing = [...en].filter((k) => !keysByLocale[loc].has(k));
      const extra = [...keysByLocale[loc]].filter((k) => !en.has(k));
      expect({ loc, missing, extra }).toEqual({ loc, missing: [], extra: [] });
    }
    for (const key of [
      "receipt.confirmButton",
      "receipt.receivedBadge",
      "receipt.editMessage",
      "wishlist.lockedNote",
      "error.wishlist_locked",
      "error.already_received",
    ]) {
      expect(en.has(key)).toBe(true);
    }
  });
});
