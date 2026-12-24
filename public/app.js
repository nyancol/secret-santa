/* Shared same-origin API client + session header for the Secret Santa minimal UI.
 * Rules: same-origin relative fetch with credentials:include only; no external
 * scripts; all DOM wiring via addEventListener (CSP scriptSrc 'self'). */
"use strict";

const SantaApp = (() => {
  /** Same-origin JSON fetch. Returns { status, ok, data }. */
  async function api(path, options = {}) {
    const init = { credentials: "include", method: "GET", ...options };
    const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
    if (
      init.body !== undefined &&
      !isFormData &&
      !init.headers?.["Content-Type"] &&
      !init.headers?.["content-type"]
    ) {
      init.headers = { ...(init.headers || {}), "Content-Type": "application/json" };
    }
    const res = await fetch(path, init);
    let data = null;
    const text = await res.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    return { status: res.status, ok: res.ok, data };
  }

  function apiError(resp) {
    return resp?.data?.error || `http_${resp?.status ?? "error"}`;
  }

  const ERROR_MESSAGES = {
    validation_error: "Invalid input — please check the highlighted fields.",
    knight_required: "Knights only — this area is for members of the Friendship.",
    brique_identity_unresolved:
      "Could not find you in the brick app — open it once so your knight account exists.",
    campaign_active: "A campaign is already live.",
    assigned: "This item is assigned — unassign it first.",
    not_clickable: "This banner has no link.",
    wrong_shape: "Unsupported format for this placement.",
    bad_state: "That action is not allowed in the current state.",
    draw_impossible:
      "No valid draw with the current roster/exclusions. Adjust the roster or exclusions and try again.",
    already_drawn: "This event was already drawn. Refreshing…",
    event_locked: "This event is locked (already drawn). Refreshing…",
    not_drawn: "The draw has not happened yet — come back after the organiser draws.",
    wishlist_locked: "Your wishlist is locked because you confirmed receipt of your gift.",
    already_received: "You already confirmed receipt of your gift.",
    not_found: "Not found. It may have been removed.",
    forbidden: "You do not have access to this.",
    unauthorized: "Your session expired. Please log in again.",
    auth_not_configured: "Login is not configured on this server.",
  };

  function tr(key, vars) {
    try {
      if (typeof window !== "undefined" && window.SantaI18n) return window.SantaI18n.t(key, vars);
    } catch {
      /* ignore */
    }
    return null;
  }

  const ERROR_CODES = [
    "validation_error",
    "knight_required",
    "brique_identity_unresolved",
    "campaign_active",
    "assigned",
    "not_clickable",
    "wrong_shape",
    "bad_state",
    "draw_impossible",
    "already_drawn",
    "event_locked",
    "not_drawn",
    "wishlist_locked",
    "already_received",
    "not_found",
    "forbidden",
    "unauthorized",
    "auth_not_configured",
  ];

  function errorMessage(code, fallback) {
    if (code) {
      const key = `error.${code}`;
      const hit = tr(key);
      // tr() returns the key itself when missing — only use it when translated.
      if (hit && hit !== key) return hit;
      // Legacy hardcoded English map (kept as fallback when i18n.js is absent).
      const legacy = ERROR_MESSAGES[code];
      if (legacy) return legacy;
    }
    return fallback || tr("error.fallback") || "Something went wrong. Please try again.";
  }

  /** Create an element with optional text content (safe: uses textContent). */
  function el(tag, text, attrs = {}) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) node.setAttribute(k, v);
    }
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function setAlert(node, message) {
    clear(node);
    if (!message) {
      node.hidden = true;
      return;
    }
    node.hidden = false;
    node.appendChild(document.createTextNode(message));
  }

  function tt(key, vars, fallback) {
    try {
      if (typeof window !== "undefined" && window.SantaI18n) return window.SantaI18n.t(key, vars);
    } catch {
      /* ignore */
    }
    return fallback;
  }

  function loginLink() {
    // Full-page navigation: /api/auth/login 302s to the IdP; fetch would not complete the flow.
    return el("a", tt("header.login", null, "Login"), { href: "/api/auth/login" });
  }

  /**
   * The IdP account page URL from /api/auth/me, safe for an anchor href:
   * only http(s) URLs pass (same guard as overlayAvatarImage) — anything
   * else (dev without an issuer, scheme abuse) yields null so the header
   * falls back to the plain avatar shell.
   */
  function profileUrlFor(raw) {
    if (typeof raw !== "string" || raw.trim() === "") return null;
    try {
      const u = new URL(raw);
      return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
    } catch {
      return null;
    }
  }

  async function initHeader() {
    const slot = document.getElementById("session");
    if (!slot) return null;
    clear(slot);
    slot.appendChild(el("span", tt("header.checking", null, "Checking session…")));

    const me = await api("/api/auth/me");
    clear(slot);
    if (me.status === 401 || me.status === 403) {
      slot.appendChild(loginLink());
      await maybeDevLogin(slot);
      return null;
    }
    if (!me.ok) {
      slot.appendChild(
        el(
          "span",
          tt(
            "header.sessionFailed",
            { error: apiError(me) },
            `Session check failed (${apiError(me)})`,
          ),
        ),
      );
      slot.appendChild(document.createTextNode(" "));
      slot.appendChild(loginLink());
      return null;
    }
    const who = me.data.displayName || me.data.id || "you";
    const whoText = String(who);
    // NOTE: the marketing entry point no longer lives in the header — knights
    // get a dedicated studio section on the My Events page instead.
    const signedInAs = tt("header.signedInAs", { who }, `Signed in as ${who} `);
    const whoSpan = el("span", signedInAs, {
      class: "session-who",
    });
    slot.appendChild(whoSpan);
    const initial = ([...whoText.trim()][0] || "?").toUpperCase();
    // The session avatar links to the user's profile on the IdP (PocketID
    // "My account" page, where the profile picture lives). A real <a> keeps
    // keyboard access (Enter) and same-tab navigation; the localized
    // accessible name replaces the old popover-toggle behaviour. Without an
    // IdP issuer (dev) there is nowhere to link, so the avatar stays a plain
    // non-navigating shell. URL guard mirrors overlayAvatarImage: only
    // http(s) hrefs are rendered, whatever the server sends.
    const profileUrl = profileUrlFor(me.data.profileUrl);
    const avatar = profileUrl
      ? el("a", initial, {
          id: "session-avatar",
          class: "session-avatar",
          href: profileUrl,
          title: whoText,
          "aria-label": tt("header.profile", null, "Open my PocketID profile"),
        })
      : el("span", initial, {
          id: "session-avatar",
          class: "session-avatar",
          title: whoText,
          "aria-label": tt("header.displayName", { who }, `Display name: ${who}`),
        });
    // PocketID profile picture layered over the initial; on load error the
    // img is removed and the initial shows again (never a broken image).
    if (me.data.avatarUrl) overlayAvatarImage(avatar, me.data.avatarUrl);
    slot.appendChild(avatar);
    const logoutLabel = tt("header.logout", null, "Logout");
    const btn = el("button", null, {
      type: "button",
      id: "logout-btn",
    });
    // Keep the accessible name on the button itself so the phone icon-only
    // variant still announces "Logout".
    btn.setAttribute("aria-label", logoutLabel);
    btn.setAttribute("title", logoutLabel);
    const iconWrap = document.createElement("span");
    iconWrap.className = "logout-icon";
    iconWrap.setAttribute("aria-hidden", "true");
    // Door + arrow glyph: inline SVG, no external asset (CSP-safe).
    iconWrap.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>';
    const labelWrap = el("span", logoutLabel, { class: "logout-label" });
    labelWrap.setAttribute("aria-hidden", "true");
    btn.appendChild(iconWrap);
    btn.appendChild(labelWrap);
    btn.addEventListener("click", async () => {
      await api("/api/auth/logout", { method: "POST" });
      window.location.reload();
    });
    slot.appendChild(btn);
    return me.data;
  }

  /** Dev-only login form; the probe 404s when DEV_LOGIN is off (incl. prod). */
  async function maybeDevLogin(slot) {
    let probe;
    try {
      probe = await api("/api/auth/dev-login");
    } catch {
      return;
    }
    if (!probe.ok) return;
    const form = el("form", null, { id: "dev-login-form" });
    form.appendChild(el("span", tt("header.devPrefix", null, " Dev login: ")));
    const input = el("input", null, {
      name: "user",
      placeholder: tt("header.devUserPh", null, "username"),
      maxlength: "32",
    });
    input.setAttribute("aria-label", "dev username");
    form.appendChild(input);
    form.appendChild(document.createTextNode(" "));
    const btn = el("button", tt("header.devLogin", null, "Dev login"), { type: "submit" });
    form.appendChild(btn);
    const err = el("p", null, { id: "dev-login-error", role: "alert" });
    err.hidden = true;
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const name = input.value.trim() || "dev";
      const res = await api("/api/auth/dev-login", {
        method: "POST",
        body: JSON.stringify({ user: name }),
      });
      if (res.ok) {
        window.location.reload();
        return;
      }
      setAlert(err, errorMessage(apiError(res)));
      slot.appendChild(err);
    });
    slot.appendChild(document.createTextNode(" "));
    slot.appendChild(form);
  }

  /**
   * Footer app version: fetches public GET /api/health and renders the
   * deployed version as a small muted "vX.Y.Z" span. The slot starts hidden
   * (see markup) so there is no placeholder flash; on failure (offline,
   * non-200, missing version) it stays hidden and the footer is untouched.
   */
  async function initFooterVersion() {
    const slot = document.getElementById("app-version");
    if (!slot) return;
    let res;
    try {
      res = await api("/api/health");
    } catch {
      return;
    }
    const raw = res?.data?.version;
    if (!res?.ok || typeof raw !== "string") return;
    const v = raw.trim();
    if (!v || v === "unknown") return;
    const text = v.startsWith("v") ? v : `v${v}`;
    slot.textContent = text;
    // Plain <span> is ARIA generic (aria-label would be ignored), so expose
    // the translated string as a tooltip — same pattern as the GitHub link.
    slot.title = tt("footer.version", { version: text }, `App version ${text}`);
    slot.hidden = false;
  }

  /**
   * PocketID picture layered inside an avatar shell; the initials behind it
   * are the fallback. Only http(s) URLs are rendered (mirrors
   * wishlistUrlLink's guard): anything else — or any load error (404,
   * offline, blocked by CSP) — leaves/removes the img so the shell shows
   * its initials. Single source of truth: /event/shared.js delegates here.
   */
  function overlayAvatarImage(shell, avatarUrl) {
    let parsed = null;
    try {
      parsed = new URL(avatarUrl);
    } catch {
      return shell;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return shell;
    const img = document.createElement("img");
    img.className = "avatar-img";
    img.alt = "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.src = parsed.href;
    // Any load failure (404, offline, mixed content) drops the picture back
    // to the initials the shell already shows.
    img.addEventListener("error", () => img.remove(), { once: true });
    shell.appendChild(img);
    return shell;
  }

  return {
    api,
    apiError,
    errorMessage,
    el,
    clear,
    setAlert,
    overlayAvatarImage,
    initHeader,
    loginLink,
    initFooterVersion,
  };
})();

if (typeof window !== "undefined") {
  window.SantaApp = SantaApp;
  document.addEventListener("DOMContentLoaded", () => {
    // Async body is fully guarded; ignore the promise explicitly.
    void SantaApp.initFooterVersion().catch(() => {
      /* footer version is best-effort */
    });
  });
}
