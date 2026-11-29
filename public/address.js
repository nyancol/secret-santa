/* Shipping address assist: FR (BAN) + IE/other (Photon) via same-origin
 * proxy GET /api/v1/addresses/suggest. No external scripts; CSP-safe.
 * Mirrors src/addresses/validation.ts — keep regexes in sync. */
"use strict";

function addrT(key, vars, fallback) {
  try {
    if (typeof window !== "undefined" && window.SantaI18n) return window.SantaI18n.t(key, vars);
  } catch {
    /* ignore */
  }
  return fallback ?? key;
}

const SantaAddress = (() => {
  function normalizeCountry(input) {
    if (typeof input !== "string") return "";
    const v = input.trim().toLowerCase();
    if (!v) return "";
    if (["fr", "fra", "france", "republique francaise", "république française"].includes(v))
      return "FR";
    if (["ie", "irl", "irlande", "ireland", "eire", "éire"].includes(v)) return "IE";
    return "OTHER";
  }

  // Display-name aware: accept translated country names (e.g. "Irlande", "Éire").
  function normalizeCountryLoose(input) {
    const direct = normalizeCountry(input);
    if (direct === "FR" || direct === "IE") return direct;
    const v = String(input || "")
      .trim()
      .toLowerCase();
    if (!v) return "";
    if (["france", "an fhrainc"].includes(v)) return "FR";
    if (
      ["irlande", "ireland", "éire", "eire", "irland", "éirinn", "an éireann", "éirinn"].includes(v)
    )
      return "IE";
    if (v.includes("éire") || v.includes("eire")) return "IE";
    return "OTHER";
  }

  function validatePostalCode(postal, country) {
    const v = String(postal || "").trim();
    if (!v) return null;
    const code = country || normalizeCountry("");
    if (code === "FR") {
      if (!/^\d{5}$/.test(v))
        return addrT(
          "profile.errPostalFR",
          null,
          "French postal codes are 5 digits (e.g., 75001).",
        );
      return null;
    }
    if (code === "IE") {
      if (!/^[A-Za-z0-9]{3}\s?[A-Za-z0-9]{4}$/.test(v))
        return addrT(
          "profile.errPostalIE",
          null,
          "Irish Eircodes look like D02 X285 (3 characters, space, 4 characters).",
        );
      const alnum = v.replace(/\s/g, "");
      if (!/[0-9]/.test(alnum) || !/[A-Za-z]/.test(alnum))
        return addrT(
          "profile.errPostalIE",
          null,
          "Irish Eircodes look like D02 X285 (3 characters, space, 4 characters).",
        );
      return null;
    }
    if (v.length < 3 || v.length > 12 || !/^[A-Za-z0-9][A-Za-z0-9 .\-]*$/.test(v))
      return addrT("profile.errPostalOther", null, "Enter a valid postal code (3–12 characters).");
    return null;
  }

  function validateAddress({ addressLine1, city, postalCode, country }) {
    const errors = {};
    const street = String(addressLine1 || "").trim();
    const c = String(city || "").trim();
    const postal = String(postalCode || "").trim();
    const co = String(country || "").trim();
    if (street && street.length < 3)
      errors.addressLine1 = addrT(
        "profile.errStreetShort",
        null,
        "Enter a street with number and name (e.g., 10 Rue de la Paix).",
      );
    if (c && c.length < 2) errors.city = addrT("profile.errCity", null, "Enter a city.");
    if (co && co.length < 2)
      errors.country = addrT("profile.errCountry", null, "Choose a country.");
    if (postal) {
      const msg = validatePostalCode(postal, normalizeCountryLoose(co));
      if (msg) errors.postalCode = msg;
    }
    return errors;
  }

  function examplesFor(country) {
    const code = normalizeCountryLoose(country);
    const lang = (() => {
      try {
        return (
          (typeof window !== "undefined" && window.SantaI18n && window.SantaI18n.current()) || "en"
        );
      } catch {
        return "en";
      }
    })();
    if (code === "FR") {
      return {
        postal: addrT("profile.postalPh.FR", null, "75001"),
        street: addrT("profile.streetPh.FR", null, "12 rue de la Grande Rue"),
        city: addrT("profile.cityPh.FR", null, "Hameau des Patates"),
        hint: addrT("profile.addrHint.FR", null, "Suggestions by BAN (Base Adresse Nationale)."),
      };
    }
    if (code === "IE") {
      return {
        postal: addrT("profile.postalPh.IE", null, "D02 X285"),
        street: addrT(
          "profile.streetPh.IE",
          null,
          lang === "ga"
            ? "10 Sráid Grafton"
            : lang === "fr"
              ? "10 Grafton Street"
              : "10 Grafton Street",
        ),
        city: addrT("profile.cityPh.IE", null, "Dublin"),
        hint: addrT(
          "profile.addrHint.IE",
          null,
          "Suggestions by Photon / OpenStreetMap; EircodesVerified by An Post.",
        ),
      };
    }
    return {
      postal: "",
      street: "",
      city: "",
      hint: addrT(
        "profile.addrHint.OTHER",
        null,
        "Start typing your street — pick a suggestion to autofill city and postal code.",
      ),
    };
  }

  function debounce(fn, ms) {
    let tm = 0;
    return (...args) => {
      window.clearTimeout(tm);
      tm = window.setTimeout(() => fn(...args), ms);
    };
  }

  /** Proxy call; returns [] on short query, network failure, or bad payload.
   * Pass `city` to scope street suggestions to the entered city. */
  async function suggest(query, country, limit = 5, extra = {}) {
    const q = String(query || "").trim();
    if (q.length < 3) return [];
    const params = new URLSearchParams({ q, limit: String(limit) });
    if (country) params.set("country", country);
    if (extra?.city?.trim()) params.set("city", extra.city.trim());
    try {
      const res = await fetch(`/api/v1/addresses/suggest?${params.toString()}`, {
        credentials: "include",
      });
      if (!res.ok) return [];
      const data = await res.json();
      const arr = Array.isArray(data) ? data : data?.suggestions;
      return Array.isArray(arr) ? arr.slice(0, limit) : [];
    } catch {
      return [];
    }
  }

  return {
    normalizeCountry: normalizeCountryLoose,
    normalizeCountryStrict: normalizeCountry,
    validatePostalCode,
    validateAddress,
    examplesFor,
    debounce,
    suggest,
  };
})();

if (typeof window !== "undefined") window.SantaAddress = SantaAddress;
