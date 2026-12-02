/* Christmas playlist player: header toggle, autoplay, long-press metal mode.
 * Same-origin only, no deps. Hidden when logged out or the playlist is empty.
 * Mute state (santa-muted) and metal state (santa-metal) persist in localStorage.
 */
"use strict";

(() => {
  const PLAYLIST_URL = "/api/v1/playlist";
  const METAL_KEY = "santa-metal";
  const LONG_PRESS_MS = 2000;
  const BRAND_SATAN = "Secret Satan";
  const PENTAGRAM_SRC = "/ui-visuals/inverted-pentagram.svg";

  const state = {
    tracks: [],
    index: 0,
    audio: null,
    muted: false,
    metal: false,
    pressTimer: null,
    failStreak: 0,
  };

  function t(key, fallback) {
    try {
      if (window.SantaI18n && typeof window.SantaI18n.t === "function") {
        return window.SantaI18n.t(key);
      }
    } catch (_e) {
      /* fall through to fallback */
    }
    return fallback;
  }

  function announce(message) {
    let live = document.getElementById("music-status");
    if (!live) {
      live = document.createElement("p");
      live.id = "music-status";
      live.setAttribute("role", "status");
      live.setAttribute("aria-live", "polite");
      live.className = "visually-hidden";
      document.body.appendChild(live);
    }
    live.textContent = message;
  }

  function currentTrack() {
    return state.tracks[state.index] || null;
  }

  function currentUrl() {
    const track = currentTrack();
    if (!track) return null;
    return state.metal && track.metalStreamUrl ? track.metalStreamUrl : track.streamUrl;
  }

  function playCurrent(resumeTime) {
    const url = currentUrl();
    if (!url || !state.audio) return;
    const pos = typeof resumeTime === "number" ? resumeTime : 0;
    state.audio.src = url;
    const applyPos = () => {
      try {
        if (pos > 0) state.audio.currentTime = pos;
      } catch (_e) {
        /* seeking before metadata is ready — start from 0 */
      }
      state.audio.removeEventListener("loadedmetadata", applyPos);
    };
    state.audio.addEventListener("loadedmetadata", applyPos);
    state.audio.play().catch(() => {
      /* play() failed (e.g. interrupted by a track switch) — user retries */
    });
  }

  function refreshToggle() {
    const btn = document.getElementById("music-toggle");
    if (!btn) return;
    let label;
    let icon;
    if (state.metal) {
      label = t("music.metalOn", "Metal mode on — activate to return to normal");
      icon = "🤘";
    } else if (state.muted) {
      label = t("music.muted", "Christmas music muted — activate to unmute");
      icon = "🔇";
    } else {
      label = t("music.playing", "Christmas music on — activate to mute");
      icon = "🔊";
    }
    btn.textContent = icon;
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-pressed", state.metal || state.muted ? "true" : "false");
  }

  function syncPentagram() {
    // Metal-only backdrop: same-origin SVG, decorative (aria-hidden),
    // removed on exit so normal mode never paints it.
    let sigil = document.querySelector(".metal-pentagram");
    if (state.metal && !sigil) {
      sigil = document.createElement("img");
      sigil.className = "metal-pentagram";
      sigil.src = PENTAGRAM_SRC;
      sigil.alt = "";
      sigil.setAttribute("aria-hidden", "true");
      sigil.decoding = "async";
      document.body.prepend(sigil);
    } else if (!state.metal && sigil) {
      sigil.remove();
    }
  }

  function applyTheme() {
    document.body.classList.toggle("metal", state.metal);
    syncPentagram();
    document.querySelectorAll('.site-header nav [data-i18n="brand"]').forEach((a) => {
      if (state.metal) {
        if (!a.dataset.brandNormal) a.dataset.brandNormal = a.textContent || "";
        a.textContent = BRAND_SATAN;
      } else if (a.textContent === BRAND_SATAN) {
        a.textContent = a.dataset.brandNormal || t("brand", "Secret Santa");
      }
    });
    document.querySelectorAll('.santa-wiii img[src$="santa.png"]').forEach((img) => {
      const holder = img.closest(".santa-wiii");
      if (!holder) return;
      const existing = holder.querySelector(".satan-horns");
      if (state.metal && !existing) {
        const horns = document.createElement("img");
        horns.className = "satan-horns";
        horns.src = "/satan-horns.svg";
        horns.alt = "";
        horns.setAttribute("aria-hidden", "true");
        holder.appendChild(horns);
      } else if (!state.metal && existing) {
        existing.remove();
      }
    });
  }

  function setMetal(on) {
    const track = currentTrack();
    if (on && !(track && track.metalStreamUrl)) return false;
    if (state.metal === on) return state.metal;
    state.metal = on;
    try {
      localStorage.setItem(METAL_KEY, on ? "1" : "0");
    } catch (_e) {
      /* private mode — metal state simply won't persist */
    }
    const pos = state.audio ? state.audio.currentTime : 0;
    const wasPaused = !state.audio || state.audio.paused;
    applyTheme();
    refreshToggle();
    if (track) {
      playCurrent(pos);
      if (wasPaused && state.audio) state.audio.pause();
    }
    announce(
      on
        ? t("music.status.metalOn", "Metal mode on")
        : t("music.status.metalOff", "Back to normal music"),
    );
    return true;
  }

  function setMuted(muted) {
    state.muted = muted;
    if (state.audio) {
      state.audio.muted = muted;
      if (!muted) {
        // First activation loads the audio (preload is "none" until then).
        if (!state.audio.src) playCurrent(0);
        else state.audio.play().catch(() => {});
      }
    }
    refreshToggle();
  }

  function shortPress() {
    if (state.metal) {
      setMetal(false);
    } else {
      setMuted(!state.muted);
    }
  }

  function buildToggle() {
    if (document.getElementById("music-toggle")) return;
    const header = document.querySelector(".site-header");
    if (!header) return;
    const nav = header.querySelector("nav");
    const brand = nav ? nav.querySelector("a") : null;
    if (!nav || !brand) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "music-toggle";
    btn.setAttribute("aria-pressed", "false");
    brand.after(btn);

    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      btn.classList.add("holding");
      state.pressTimer = window.setTimeout(() => {
        state.pressTimer = null;
        btn.classList.remove("holding");
        setMetal(true);
      }, LONG_PRESS_MS);
    });
    const dropHold = () => {
      // Aborted gesture (pointer left the button, or the touch browser
      // cancelled it): stop the timer silently, never as a short-press.
      if (state.pressTimer) {
        window.clearTimeout(state.pressTimer);
        state.pressTimer = null;
      }
      btn.classList.remove("holding");
    };
    const cancelHold = () => {
      // pointerup: releasing the button is a tap — mute toggle (or metal exit).
      const tapped = state.pressTimer !== null;
      dropHold();
      if (tapped) shortPress();
    };
    btn.addEventListener("pointerup", cancelHold);
    btn.addEventListener("pointerleave", dropHold);
    // Touch browsers may pre-empt the gesture (e.g. scroll takeover).
    btn.addEventListener("pointercancel", dropHold);
    // Belt-and-braces against the iOS long-press text-selection/callout
    // (CSS user-select/touch-callout already deny it).
    btn.addEventListener("selectstart", (e) => e.preventDefault());
    btn.addEventListener("contextmenu", (e) => e.preventDefault());

    // Keyboard fallback: Enter/Space fire click with detail 0. Pointer taps
    // already acted on pointerup and arrive here with detail > 0, so this
    // never double-fires.
    btn.addEventListener("click", (e) => {
      if (e.detail === 0) shortPress();
    });

    // Phone mode: the header is too crammed — relocate the toggle into the
    // footer next to the language selector (as its sibling, not inside the
    // role="group" so screen readers don't file it under "Language").
    // Desktop keeps it in the header next to the brand. Re-evaluated live
    // on viewport changes.
    const phoneMq = window.matchMedia("(max-width: 640px)");
    const placeToggle = () => {
      const slot = document.getElementById("lang-switcher");
      if (phoneMq.matches && slot) slot.after(btn);
      else brand.after(btn);
    };
    placeToggle();
    if (typeof phoneMq.addEventListener === "function") {
      phoneMq.addEventListener("change", placeToggle);
    } else if (typeof phoneMq.addListener === "function") {
      phoneMq.addListener(placeToggle);
    }
    refreshToggle();
  }

  async function init() {
    let storedMetal = "0";
    try {
      storedMetal = localStorage.getItem(METAL_KEY) || "0";
    } catch (_e) {
      /* private mode — defaults apply */
    }
    // Audio always starts muted: the user must actively enable it.
    // (preload stays "none" so nothing is fetched before the first click.)
    state.muted = true;
    state.metal = storedMetal === "1";

    let tracks = [];
    try {
      const res = await fetch(PLAYLIST_URL, { credentials: "same-origin" });
      if (!res.ok) return; // logged out or unavailable — no toggle
      const body = await res.json();
      tracks = Array.isArray(body.tracks) ? body.tracks : [];
    } catch (_e) {
      return; // offline/backend down — stay silent
    }
    if (tracks.length === 0) return;
    state.tracks = tracks;

    state.audio = new Audio();
    state.audio.preload = "none";
    state.audio.muted = true;
    state.audio.addEventListener("ended", () => {
      state.index = (state.index + 1) % state.tracks.length;
      playCurrent(0);
    });
    state.audio.addEventListener("playing", () => {
      state.failStreak = 0;
    });
    state.audio.addEventListener("error", () => {
      // Skip dead files, but stop after a full cycle of failures instead of
      // looping forever (e.g. files removed after the playlist was scanned).
      state.failStreak += 1;
      if (state.failStreak >= state.tracks.length) {
        state.failStreak = 0;
        announce(t("music.status.failed", "Music unavailable — playback stopped"));
        return;
      }
      state.index = (state.index + 1) % state.tracks.length;
      playCurrent(0);
    });

    buildToggle();
    if (state.metal && !currentTrack().metalStreamUrl) state.metal = false;
    applyTheme();
    refreshToggle();

    document.addEventListener("keydown", (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target && e.target.tagName) || "";
      if ((e.key === "m" || e.key === "M") && tag !== "INPUT" && tag !== "TEXTAREA") {
        setMetal(!state.metal);
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
