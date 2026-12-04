/* Christmas playlist player: header toggle, muted by default, click-cycle
 * muted → normal → metal → muted. Same-origin only, no deps. Hidden when
 * logged out or the playlist is empty. Muted state (santa-muted) and metal
 * state (santa-metal) persist in localStorage; metal mode is always musical
 * (never muted), and leaving metal restores the standard theme.
 */
"use strict";

(() => {
  const PLAYLIST_URL = "/api/v1/playlist";
  const METAL_KEY = "santa-metal";
  const MUTED_KEY = "santa-muted";
  const BRAND_SATAN = "Secret Satan";
  const PENTAGRAM_SRC = "/ui-visuals/inverted-pentagram.svg";

  const state = {
    tracks: [],
    index: 0,
    audio: null,
    muted: false,
    metal: false,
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

  // Inline SVG icons (CSP-safe, no emoji): Feather-style speaker with waves
  // when playing, speaker with a cross when muted, speaker with a star for
  // metal mode. Matches the Stitch My Events (Evergreen/Mobile) mockups.
  const SVG_OPEN =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
  const SVG_CLOSE = "</svg>";
  const SPEAKER_POLY = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>';
  const ICON_ON =
    SVG_OPEN +
    SPEAKER_POLY +
    '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>' +
    '<path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>' +
    SVG_CLOSE;
  const ICON_OFF =
    SVG_OPEN +
    SPEAKER_POLY +
    '<line x1="23" y1="9" x2="17" y2="15"/>' +
    '<line x1="17" y1="9" x2="23" y2="15"/>' +
    SVG_CLOSE;
  const ICON_METAL =
    SVG_OPEN +
    SPEAKER_POLY +
    '<path d="M16 4l1.5 3 3.5.5-2.5 2.5.5 3.5-3-1.5-3 1.5.5-3.5L14 7.5l3.5-.5L16 4z"/>' +
    SVG_CLOSE;

  function refreshToggle() {
    const btn = document.getElementById("music-toggle");
    if (!btn) return;
    let label;
    let icon;
    if (state.metal) {
      label = t("music.metalOn", "Metal mode on — activate to mute");
      icon = ICON_METAL;
    } else if (state.muted) {
      label = t("music.muted", "Christmas music muted — activate for Christmas music");
      icon = ICON_OFF;
    } else {
      label = t("music.playing", "Christmas music on — activate for metal mode");
      icon = ICON_ON;
    }
    btn.innerHTML = icon;
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-pressed", state.muted ? "false" : "true");
    // Playing state gets the filled mint treatment from the mockups
    // (base button stays the outlined circle).
    btn.classList.toggle("playing", !state.muted);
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

  function lockSessionWidths() {
    // Same treatment for the session identity ("Signed in as …" + logout):
    // the metal theme swaps the body font, so pin each text-bearing box to
    // its widest rendering to keep the whole right side of the header still.
    // No-op on phone (identity text hidden; logout is a fixed circle) and
    // when logged out (no session nodes yet — the slot observer retries).
    const slot = document.getElementById("session");
    if (!slot) return;
    const boxes = [...slot.querySelectorAll(".session-who, #logout-btn")].filter(
      (el) => el.offsetParent,
    );
    if (!boxes.length) return;
    const wasMetal = document.body.classList.contains("metal");
    boxes.forEach((el) => {
      el.style.minWidth = "";
    });
    let w = 0;
    const widths = new Map();
    for (const metal of [false, true]) {
      document.body.classList.toggle("metal", metal);
      boxes.forEach((el) => {
        const key = el.id || el.className;
        widths.set(key, Math.max(widths.get(key) || 0, el.offsetWidth));
      });
    }
    document.body.classList.toggle("metal", wasMetal);
    boxes.forEach((el) => {
      const key = el.id || el.className;
      el.style.minWidth = `${Math.ceil(widths.get(key) + 1)}px`;
    });
  }

  function lockHeaderWidths() {
    lockBrandWidth();
    lockSessionWidths();
  }

  function lockBrandWidth() {
    // Reserve the widest brand rendering up front so toggling the wordmark
    // never reflows the header: measure every (text, size) combination —
    // normal/metal text each at normal/metal size — synchronously (no paint
    // happens mid-measure), then pin the max as min-width. Either side can
    // win depending on the loaded fonts (e.g. metal is narrower when the
    // display webfont falls back). Re-run when fonts arrive or the viewport
    // crosses the phone breakpoint (different metal sizes each side).
    const anchors = document.querySelectorAll('.site-header nav [data-i18n="brand"]');
    if (!anchors.length) return;
    const wasMetal = document.body.classList.contains("metal");
    let w = 0;
    anchors.forEach((a) => {
      const prev = a.textContent;
      a.style.minWidth = ""; // drop any earlier pin so it can't inflate this measure
      const texts = [...new Set([prev, a.dataset.brandNormal, BRAND_SATAN].filter(Boolean))];
      for (const metal of [false, true]) {
        document.body.classList.toggle("metal", metal);
        for (const text of texts) {
          a.textContent = text;
          w = Math.max(w, a.offsetWidth);
        }
      }
      a.textContent = prev;
    });
    document.body.classList.toggle("metal", wasMetal);
    anchors.forEach((a) => {
      a.style.minWidth = `${Math.ceil(w + 1)}px`;
    });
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

  function persistMuted(muted) {
    try {
      localStorage.setItem(MUTED_KEY, muted ? "1" : "0");
    } catch (_e) {
      /* private mode — muted state simply won't persist */
    }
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
    applyTheme();
    if (on) {
      // Metal is always musical: entering metal mode unmutes.
      state.muted = false;
      persistMuted(false);
      if (state.audio) {
        state.audio.muted = false;
        if (track) playCurrent(state.audio.currentTime || 0);
        else state.audio.play().catch(() => {});
      }
      refreshToggle();
      announce(t("music.status.metalOn", "Metal mode on"));
    } else {
      // Exiting metal restores the standard theme (applied above) and swaps
      // the audio source back to the normal stream at the same position, so
      // a later unmute never plays the metal variant in normal mode. The
      // caller (advanceCycle) decides the muted state, landing the toggle
      // in muted with its own announcement.
      if (state.audio && state.audio.src) {
        playCurrent(state.audio.currentTime || 0);
      }
      refreshToggle();
    }
    return true;
  }

  function setMuted(muted) {
    state.muted = muted;
    persistMuted(muted);
    if (state.audio) {
      state.audio.muted = muted;
      if (!muted) {
        // First activation loads the audio (preload is "none" until then).
        if (!state.audio.src) playCurrent(0);
        else state.audio.play().catch(() => {});
      }
    }
    refreshToggle();
    announce(
      muted
        ? t("music.status.muted", "Christmas music muted")
        : t("music.status.normal", "Christmas music on"),
    );
  }

  function advanceCycle() {
    // Toggle cycle, starting muted: muted → normal → metal → muted.
    // Leaving metal restores the standard theme (setMetal(false)) and
    // lands in muted; from normal with no metal stream, fall back to
    // muted instead of getting stuck.
    if (state.metal) {
      setMetal(false);
      setMuted(true);
    } else if (state.muted) {
      setMuted(false);
    } else {
      if (!setMetal(true)) setMuted(true); // no metal stream: fall back to muted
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

    // Single click/tap advances the cycle (keyboard Enter/Space fire click
    // too) — no long-press gesture anymore.
    btn.addEventListener("click", () => {
      advanceCycle();
    });

    // The toggle always lives in the header next to the brand (desktop and
    // phone): the top bar keeps it reachable so the music can be stopped
    // quickly. No footer relocation.
    refreshToggle();
  }

  async function init() {
    let storedMetal = "0";
    let storedMuted = null;
    try {
      storedMetal = localStorage.getItem(METAL_KEY) || "0";
      storedMuted = localStorage.getItem(MUTED_KEY);
    } catch (_e) {
      /* private mode — defaults apply */
    }
    // The cycle starts muted: a fresh visit (no stored preference) lands in
    // muted and attempts no autoplay until the user opts in. Stored state
    // wins: stored metal starts in metal (always musical), otherwise the
    // stored muted flag wins.
    state.metal = storedMetal === "1";
    if (state.metal) {
      state.muted = false;
    } else if (storedMuted === null) {
      state.muted = true;
    } else {
      state.muted = storedMuted === "1";
    }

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
    state.audio.preload = "auto";
    state.audio.muted = state.muted;
    state.audio.addEventListener("ended", () => {
      state.index = (state.index + 1) % state.tracks.length;
      playCurrent(0);
    });
    // Browsers block autoplay before the first user gesture: retry on the
    // first pointer/key interaction, then drop the listeners once playing.
    const resumeOnGesture = () => {
      if (state.audio && !state.muted) state.audio.play().catch(() => {});
    };
    window.addEventListener("pointerdown", resumeOnGesture);
    window.addEventListener("keydown", resumeOnGesture);
    state.audio.addEventListener("playing", () => {
      state.failStreak = 0;
      window.removeEventListener("pointerdown", resumeOnGesture);
      window.removeEventListener("keydown", resumeOnGesture);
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
    if (state.metal && !currentTrack().metalStreamUrl) {
      // Stored metal with no metal stream: sit in normal instead of metal.
      state.metal = false;
      state.muted = false;
      try {
        localStorage.setItem(METAL_KEY, "0");
      } catch (_e) {
        /* private mode — metal state simply won't persist */
      }
      persistMuted(false);
    }
    applyTheme();
    refreshToggle();
    // Start muted: no autoplay attempt until the user opts in (the gesture
    // listeners above only resume audible playback anyway).
    if (!state.muted) playCurrent(0);
    // Pin the header boxes to their widest renderings so theme swaps never
    // reflow the header; re-pin once webfonts arrive and on resize.
    // The session identity is populated asynchronously by initHeader, so
    // watch the slot and pin it whenever it (re)builds, as well as trying
    // once directly (it may already be built).
    lockHeaderWidths();
    try {
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(lockHeaderWidths).catch(() => {});
      }
    } catch (_e) {
      /* older browsers — initial pin stands */
    }
    window.addEventListener("resize", lockHeaderWidths);
    try {
      const slot = document.getElementById("session");
      if (slot && typeof MutationObserver === "function") {
        new MutationObserver(lockSessionWidths).observe(slot, { childList: true });
      }
    } catch (_e) {
      /* observer unavailable — initial pin stands */
    }

    document.addEventListener("keydown", (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target && e.target.tagName) || "";
      if ((e.key === "m" || e.key === "M") && tag !== "INPUT" && tag !== "TEXTAREA") {
        advanceCycle();
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
