/* Santa "wiiii" easter egg: clicking a Santa plays alternating sounds + a 360° spin. */
"use strict";

document.addEventListener("DOMContentLoaded", () => {
  const sounds = ["/sounds/wiii-1.m4a", "/sounds/wiii-2.m4a"];
  let next = 0;
  const reduceMotion =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : { matches: false };

  document.querySelectorAll(".santa-wiii").forEach((btn) => {
    btn.addEventListener("animationend", () => btn.classList.remove("spin"));
    btn.addEventListener("click", () => {
      const src = sounds[next % sounds.length];
      next += 1;
      try {
        const audio = new Audio(src);
        const played = audio.play();
        if (played && typeof played.catch === "function") played.catch(() => {});
      } catch {
        /* audio is decorative — never break the page */
      }
      if (reduceMotion.matches) return;
      btn.classList.remove("spin");
      void btn.offsetWidth;
      btn.classList.add("spin");
    });
  });
});
