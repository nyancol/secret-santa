/* Top-header prank banner (sponsored-prank-ads v1, banner only).
 * Same-origin only, no deps. Renders #top-ad-banner below .site-header on
 * logged-in views; logged-out (401/204) leaves the slot hidden.
 * Rules: textContent only (never innerHTML), https: links only with
 * rel=noopener, ?noads bypass, GIFs frozen under prefers-reduced-motion. */
"use strict";

const SantaAds = (() => {
  const SLOT_ID = "top-ad-banner";
  const PLACEMENT = "top-header";

  function isHttpsUrl(value) {
    if (typeof value !== "string" || value === "") return false;
    try {
      return new URL(value, window.location.origin).protocol === "https:";
    } catch {
      return false;
    }
  }

  function clear(slot) {
    while (slot.firstChild) slot.removeChild(slot.firstChild);
  }

  function freezeGif(img) {
    // Draw the first decoded frame to canvas so reduced-motion users see a
    // still. If anything fails, leave the <img> as-is.
    try {
      const canvas = document.createElement("canvas");
      const draw = () => {
        try {
          if (!img.naturalWidth) return;
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          ctx.drawImage(img, 0, 0);
          canvas.setAttribute("role", "img");
          const alt = img.getAttribute("alt");
          if (alt) canvas.setAttribute("aria-label", alt);
          img.replaceWith(canvas);
        } catch {
          /* keep animated img */
        }
      };
      if (img.complete && img.naturalWidth) draw();
      else img.addEventListener("load", draw, { once: true });
    } catch {
      /* keep animated img */
    }
  }

  function renderInto(slot, creative) {
    clear(slot);
    const media = creative.media || {};
    const linkUrl = creative.link && creative.link.url ? creative.link.url : null;
    const clickable = Boolean(creative.clickable) && isHttpsUrl(linkUrl);

    const wrap = clickable ? document.createElement("a") : document.createElement("div");
    wrap.className = "ad-frame";
    if (clickable) {
      wrap.setAttribute("href", linkUrl);
      wrap.setAttribute("target", "_blank");
      wrap.setAttribute("rel", "noopener");
    } else {
      wrap.setAttribute("role", "img");
      if (media.alt) wrap.setAttribute("aria-label", media.alt);
    }

    const img = document.createElement("img");
    img.className = "ad-media";
    img.setAttribute("src", media.url);
    img.setAttribute("alt", media.alt || "");
    img.setAttribute("loading", "lazy");
    img.setAttribute("decoding", "async");
    img.setAttribute("width", "1200");
    img.setAttribute("height", "120");
    wrap.appendChild(img);

    if (
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      media.mime === "image/gif"
    ) {
      freezeGif(img);
    }

    slot.appendChild(wrap);
    slot.hidden = false;
  }

  async function track(id, kind, viewToken) {
    try {
      await fetch(`/api/v1/ads/${encodeURIComponent(id)}/${kind}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewToken }),
      });
    } catch {
      /* best-effort */
    }
  }

  function observe(slot, creative) {
    if (!("IntersectionObserver" in window)) {
      void track(creative.libraryItemId || creative.id, "impression", creative.viewToken);
      return;
    }
    const seen = new Set();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && !seen.has(creative.viewToken)) {
            seen.add(creative.viewToken);
            void track(creative.libraryItemId || creative.id, "impression", creative.viewToken);
            io.disconnect();
          }
        }
      },
      { threshold: 0.3 },
    );
    io.observe(slot);
  }

  async function serveTopBanner() {
    const slot = document.getElementById(SLOT_ID);
    if (!slot) return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has("noads")) return;
    } catch {
      /* ignore */
    }
    let res;
    try {
      res = await fetch(`/api/v1/ads/serve?placement=${PLACEMENT}`, {
        credentials: "include",
      });
    } catch {
      return; // offline: stay hidden
    }
    if (res.status === 204 || res.status === 401) return;
    if (!res.ok) return;
    let creative = null;
    try {
      creative = await res.json();
    } catch {
      return;
    }
    if (!creative || !creative.media || !creative.media.url) return;
    if (typeof creative.media.url !== "string" || !creative.media.url.startsWith("/")) return;
    renderInto(slot, creative);
    observe(slot, creative);
    slot.addEventListener(
      "click",
      (ev) => {
        const anchor = ev.target instanceof Element ? ev.target.closest("a.ad-frame") : null;
        if (!anchor) return;
        void track(creative.libraryItemId || creative.id, "click", creative.viewToken);
      },
      { once: false },
    );
  }

  return { serveTopBanner, isHttpsUrl };
})();

if (typeof window !== "undefined") {
  window.SantaAds = SantaAds;
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => void SantaAds.serveTopBanner());
    } else {
      void SantaAds.serveTopBanner();
    }
  }
}
