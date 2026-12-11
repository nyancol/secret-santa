// Header session avatar = link to the IdP profile (PocketID account page).
//
// Contract: with an OIDC issuer configured, /api/auth/me carries profileUrl
// and initHeader renders the session avatar as a real <a href> — keyboard
// operable (native anchor), localized accessible name, same-tab navigation.
// Without an issuer (dev login) the avatar stays a plain non-navigating
// shell. Both keep the initials fallback + PocketID picture overlay.
// @vitest-environment happy-dom
import { readFile } from "node:fs/promises";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const appJs = await readFile(path.join(import.meta.dirname, "..", "public", "app.js"), "utf8");
const i18nJs = await readFile(path.join(import.meta.dirname, "..", "public", "i18n.js"), "utf8");

const PROFILE_URL = "https://pocket.example/settings/account";

function meResponse(data: Record<string, unknown>, status = 200): Response {
  return {
    ok: status < 400,
    status,
    text: async () => JSON.stringify(data),
  } as unknown as Response;
}

/** Minimal /api/auth/me stub: happy-dom has no Fastify. */
function stubMe(data: Record<string, unknown>) {
  return (url: string | URL | Request) => {
    if (String(url).endsWith("/api/auth/me")) return Promise.resolve(meResponse(data));
    throw new Error(`unexpected fetch: ${url}`);
  };
}

beforeAll(() => {
  window.eval(i18nJs); // window.SantaI18n
  window.eval(appJs); // window.SantaApp
});

describe("session avatar as IdP profile link", () => {
  it("renders an anchor to profileUrl with the localized accessible name", async () => {
    document.body.innerHTML = `<header class="site-header"><div id="session"></div></header>`;
    window.fetch = stubMe({
      id: "u1",
      displayName: "Alice",
      avatarUrl: null,
      profileUrl: PROFILE_URL,
    });
    await window.SantaApp.initHeader();
    const link = document.querySelector("#session-avatar") as HTMLAnchorElement;
    expect(link).not.toBeNull();
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe(PROFILE_URL);
    // No target attribute => same-tab navigation (native anchor behavior).
    expect(link.hasAttribute("target")).toBe(false);
    // Keyboard: a native anchor is Enter-activatable; the accessible name
    // comes from the i18n bundle (en shown here).
    expect(link.getAttribute("aria-label")).toBe("Open my PocketID profile");
    expect(link.textContent).toBe("A");
  });

  it("layers the PocketID picture over the initials inside the link", async () => {
    document.body.innerHTML = `<header class="site-header"><div id="session"></div></header>`;
    window.fetch = stubMe({
      id: "u1",
      displayName: "Alice",
      avatarUrl: "https://pocket.example/pic.png",
      profileUrl: PROFILE_URL,
    });
    await window.SantaApp.initHeader();
    const link = document.querySelector("#session-avatar") as HTMLAnchorElement;
    expect(link.tagName).toBe("A");
    const img = link.querySelector(".avatar-img") as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.src).toBe("https://pocket.example/pic.png");
  });

  it("falls back to a plain shell when no issuer is configured", async () => {
    document.body.innerHTML = `<header class="site-header"><div id="session"></div></header>`;
    window.fetch = stubMe({ id: "u1", displayName: "Bob", avatarUrl: null, profileUrl: null });
    await window.SantaApp.initHeader();
    const shell = document.querySelector("#session-avatar") as HTMLElement;
    expect(shell).not.toBeNull();
    expect(shell.tagName).not.toBe("A");
    expect(shell.getAttribute("href")).toBe(null);
    expect(shell.textContent).toBe("B");
  });

  it("ignores non-http(s) profileUrl values (href guard)", async () => {
    document.body.innerHTML = `<header class="site-header"><div id="session"></div></header>`;
    window.fetch = stubMe({
      id: "u1",
      displayName: "Bob",
      avatarUrl: null,
      profileUrl: "javascript:alert(1)",
    });
    await window.SantaApp.initHeader();
    const shell = document.querySelector("#session-avatar") as HTMLElement;
    expect(shell.tagName).not.toBe("A");
    expect(shell.getAttribute("href")).toBe(null);
  });

  it("localizes the accessible name (fr, ga)", async () => {
    for (const [lang, label] of [
      ["fr", "Ouvrir mon profil PocketID"],
      ["ga", "Oscail mo phróifíl PocketID"],
    ] as const) {
      document.body.innerHTML = `<header class="site-header"><div id="session"></div></header>`;
      window.SantaI18n.setLang(lang);
      window.fetch = stubMe({
        id: "u1",
        displayName: "Alice",
        avatarUrl: null,
        profileUrl: PROFILE_URL,
      });
      await window.SantaApp.initHeader();
      const link = document.querySelector("#session-avatar") as HTMLAnchorElement;
      expect(link.getAttribute("aria-label")).toBe(label);
    }
  });
});
