/* Shared presentational helpers for the event page.
 * SantaApp is the global from /app.js, SantaI18n from /i18n.js (both classic
 * scripts loaded before the module). */

/** Translated string with English fallback (mirrors upstream event.js helper). */
export function t(key, vars, fallback) {
  try {
    if (typeof window !== "undefined" && window.SantaI18n) return window.SantaI18n.t(key, vars);
  } catch {
    /* ignore */
  }
  return fallback ?? key;
}

/**
 * Avatar shell: the initials span is the always-present fallback. When the
 * user has a PocketID profile picture, an <img> is layered on top (absolute
 * overlay, see .avatar-img CSS) and removed again on load error, so a 404,
 * offline PocketID or blocked image degrades to the initials — never a
 * broken-image icon.
 */
export function avatarFor(name, avatarUrl) {
  const initial = (name || "?").trim().charAt(0).toUpperCase() || "?";
  const shell = SantaApp.el("span", initial, { class: "avatar", "aria-hidden": "true" });
  if (avatarUrl) overlayAvatarImage(shell, avatarUrl);
  return shell;
}

/** PocketID picture layered inside an avatar shell (initials stay behind it). */
export function overlayAvatarImage(shell, avatarUrl) {
  const img = document.createElement("img");
  img.className = "avatar-img";
  img.alt = "";
  img.loading = "lazy";
  img.referrerPolicy = "no-referrer";
  img.src = avatarUrl;
  // Any load failure (404, offline, mixed content) drops the picture back
  // to the initials the shell already shows.
  img.addEventListener("error", () => img.remove(), { once: true });
  shell.appendChild(img);
  return shell;
}

/** Icon link opening a wishlist URL; null when absent or not http(s). */
export function wishlistUrlLink(url, label) {
  if (!url) return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const a = SantaApp.el("a", "↗", {
    href: parsed.href,
    target: "_blank",
    rel: "noopener noreferrer",
    class: "wish-link-icon",
    title: parsed.href,
    "aria-label": t("wishlist.openLink", { label }, `Open link for ${label}`),
  });
  return a;
}

export const DIR_AVATAR_VARIANTS = ["avatar-mint", "avatar-warm", "avatar-berry"];
export const DIR_WISH_PREVIEW = 4;

export function dirInitials(name) {
  const words = (name || "?").trim().split(/\s+/).filter(Boolean);
  const picks = words.slice(0, 2).map((w) => w.charAt(0).toUpperCase());
  return picks.length ? picks.join("") : "?";
}
