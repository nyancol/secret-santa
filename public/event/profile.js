/* My shipping profile: view/edit + street/city autocomplete assist.
 * SantaAddress is the global from /address.js (classic script loaded before the module). */
import { state } from "./state.js";
import { t } from "./shared.js";

const PROFILE_FIELDS = ["addressLine1", "city", "postalCode", "country", "notes"];

function profileLabel(f) {
  const map = {
    addressLine1: t("profile.street", null, "Street"),
    city: t("profile.city", null, "City"),
    postalCode: t("profile.postal", null, "Postal code"),
    country: t("profile.country", null, "Country"),
    notes: t("profile.notes", null, "Notes"),
  };
  return map[f] || f;
}

// Pick-from-suggestions state: a field validates only when its current value
// was picked from the recommendations, unless the providers returned zero
// suggestions for both street and city (outage fallback).
const addrPick = {
  street: "",
  city: "",
  streetOffered: true,
  cityOffered: true,
};

function storedProfile() {
  const self = (state.directory || []).find((d) => d.userId === state.me.id);
  return self?.profile || null;
}

function profileHasValues(p) {
  if (!p) return false;
  return PROFILE_FIELDS.some((f) => p[f] != null && String(p[f]).trim() !== "");
}

function fillProfileForm(p) {
  const form = document.getElementById("profile-form");
  for (const f of PROFILE_FIELDS) {
    if (p[f] == null || !form.elements[f]) continue;
    if (f === "country") {
      setCountryValue(form.elements[f], String(p[f]));
      continue;
    }
    form.elements[f].value = p[f];
  }
  // Trust stored values as previously picked so reopening the form validates.
  addrPick.street = form.elements.addressLine1 ? form.elements.addressLine1.value.trim() : "";
  addrPick.city = form.elements.city ? form.elements.city.value.trim() : "";
  addrPick.streetOffered = true;
  addrPick.cityOffered = true;
  updateAddrHints();
  clearProfileFieldErrors();
}

/** Map legacy/stored values (FR, IE, lowercase) onto the country <select>. */
function setCountryValue(select, stored) {
  const v = String(stored || "").trim();
  if (!v) {
    select.value = "";
    return;
  }
  const code = window.SantaAddress ? window.SantaAddress.normalizeCountry(v) : "";
  const mapped = code === "FR" ? "France" : code === "IE" ? "Ireland" : null;
  const options = Array.from(select.options).map((o) => o.value);
  if (mapped && options.includes(mapped)) {
    select.value = mapped;
    return;
  }
  const exact = options.find((o) => o.toLowerCase() === v.toLowerCase());
  if (exact) {
    select.value = exact;
    return;
  }
  if (code === "OTHER" && !options.includes(v)) {
    const opt = document.createElement("option");
    opt.value = v;
    opt.textContent = v;
    const other = Array.from(select.options).find((o) => o.value === "Other");
    if (other) select.insertBefore(opt, other);
    else select.appendChild(opt);
    select.value = v;
    return;
  }
  select.value = options.includes("Other") ? "Other" : "";
}

function setProfileFieldError(field, message) {
  const node = document.getElementById(`err-${field}`);
  if (!node) return;
  SantaApp.setAlert(node, message);
  const form = document.getElementById("profile-form");
  const input = form?.elements[field];
  if (input) input.setAttribute("aria-invalid", message ? "true" : "false");
}

function clearProfileFieldErrors() {
  for (const f of ["addressLine1", "city", "postalCode", "country"]) {
    setProfileFieldError(f, null);
  }
}

/** Live FR/IE examples + placeholders driven by the country select. */
function updateAddrHints() {
  if (!window.SantaAddress) return;
  const form = document.getElementById("profile-form");
  const country = form?.elements.country?.value || "";
  const ex = window.SantaAddress.examplesFor(country);
  const street = form?.elements.addressLine1;
  const city = form?.elements.city;
  const postal = form?.elements.postalCode;
  const hint = document.getElementById("addr-hint");
  const code = window.SantaAddress.normalizeCountry(country);
  if (street && ex.street) street.placeholder = ex.street;
  if (city && ex.city) city.placeholder = ex.city;
  if (postal)
    postal.placeholder =
      ex.postal ||
      (code === "FR"
        ? t("profile.postalPh.FR", null, "75001")
        : code === "IE"
          ? t("profile.postalPh.IE", null, "D02 X285")
          : t("profile.postalPh.OTHER", null, "Postal code"));
  if (hint) {
    SantaApp.clear(hint);
    hint.appendChild(
      document.createTextNode(
        code === "FR" || code === "IE" || !country
          ? ex.hint
          : window.SantaAddress.examplesFor("").hint,
      ),
    );
  }
}

function readProfileForm() {
  const form = document.getElementById("profile-form");
  return {
    addressLine1: form.elements.addressLine1?.value || "",
    city: form.elements.city?.value || "",
    postalCode: form.elements.postalCode?.value || "",
    country: form.elements.country?.value || "",
  };
}

function validateProfileForm() {
  if (!window.SantaAddress) return {};
  const errors = window.SantaAddress.validateAddress(readProfileForm());
  const fallback = addrPick.streetOffered === false && addrPick.cityOffered === false;
  if (!fallback) {
    const form = document.getElementById("profile-form");
    const streetVal = (form.elements.addressLine1?.value || "").trim();
    const cityVal = (form.elements.city?.value || "").trim();
    if (streetVal && streetVal !== addrPick.street)
      errors.addressLine1 = t("profile.pickStreet", null, "Pick a suggested street from the list.");
    if (cityVal && cityVal !== addrPick.city)
      errors.city = t("profile.pickCity", null, "Pick a suggested city from the list.");
  }
  clearProfileFieldErrors();
  for (const [field, msg] of Object.entries(errors)) setProfileFieldError(field, msg);
  updateAddrFallbackNotice(fallback);
  return errors;
}

function updateAddrFallbackNotice(fallback) {
  const hint = document.getElementById("addr-hint");
  if (!hint || !window.SantaAddress) return;
  const form = document.getElementById("profile-form");
  const country = form?.elements.country?.value || "";
  if (!fallback) {
    updateAddrHints();
    return;
  }
  void country;
  SantaApp.clear(hint);
  hint.appendChild(
    document.createTextNode(
      t("profile.fallback", null, "Suggestions unavailable — you can save a typed address."),
    ),
  );
}

export function initAddressAssist() {
  const form = document.getElementById("profile-form");
  if (!form || !window.SantaAddress) return;
  const street = form.elements.addressLine1;
  const city = form.elements.city;
  const country = form.elements.country;
  const postal = form.elements.postalCode;
  const streetBox = document.getElementById("addr-suggest");
  const cityBox = document.getElementById("city-suggest");
  if (!street || !streetBox || !city || !cityBox) return;

  updateAddrHints();
  attachAutocomplete({
    input: street,
    box: streetBox,
    field: "addressLine1",
    pickKey: "street",
    offeredKey: "streetOffered",
    requireKey: "street",
    focusNext: () => city?.focus?.(),
  });
  attachAutocomplete({
    input: city,
    box: cityBox,
    field: "city",
    pickKey: "city",
    offeredKey: "cityOffered",
    requireKey: "city",
    focusNext: () => form.elements.postalCode?.focus?.(),
  });
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest?.(".addr-field")) {
      streetBox.hidden = true;
      cityBox.hidden = true;
    }
  });
  country?.addEventListener("change", () => {
    updateAddrHints();
    addrPick.street = "";
    addrPick.city = "";
    addrPick.streetOffered = true;
    addrPick.cityOffered = true;
    validateProfileForm();
  });
  postal?.addEventListener("input", () => setProfileFieldError("postalCode", null));
  country?.addEventListener("input", () => setProfileFieldError("country", null));

  function attachAutocomplete({ input, box, field, pickKey, offeredKey, requireKey, focusNext }) {
    let current = [];
    let activeIndex = -1;
    const debounced = window.SantaAddress.debounce(onType, 250);
    input.addEventListener("input", () => {
      if (input.value.trim() !== addrPick[pickKey]) addrPick[pickKey] = "";
      setProfileFieldError(field, null);
      addrPick[offeredKey] = true;
      debounced();
    });
    input.addEventListener("keydown", (ev) => onKey(ev));
    input.addEventListener("blur", () => {
      window.setTimeout(() => {
        box.hidden = true;
      }, 150);
    });

    async function onType() {
      const q = input.value;
      if (q.trim().length < 3) {
        box.hidden = true;
        return;
      }
      // Street suggestions are scoped to the entered city; an empty city
      // searches the whole country. City suggestions stay country-wide.
      const scope = field === "addressLine1" ? { city: city?.value || "" } : {};
      const items = await window.SantaAddress.suggest(q, country?.value || "", 5, scope);
      addrPick[offeredKey] = items.length > 0;
      render(items);
    }

    function render(items) {
      // Prefer suggestions that actually carry the field being filled (a
      // city-level match must not offer its name as a street); fall back to
      // the full list when none qualify.
      const qualified = (items || []).filter((s) => s[requireKey]);
      current = qualified.length > 0 ? qualified : items || [];
      activeIndex = -1;
      SantaApp.clear(box);
      if (current.length === 0) {
        box.hidden = true;
        validateProfileForm();
        return;
      }
      const prefix = field === "city" ? "city" : "addr";
      current.forEach((s, i) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        li.id = `${prefix}-opt-${i}`;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        const main = document.createElement("span");
        main.textContent = s.label;
        btn.appendChild(main);
        if (s.source) {
          const meta = document.createElement("span");
          meta.className = "addr-meta";
          meta.textContent =
            s.source === "ban"
              ? t("addr.sourceBan", null, "BAN · France")
              : t("addr.sourcePhoton", null, "Photon · OpenStreetMap");
          btn.appendChild(meta);
        }
        btn.addEventListener("mousedown", (ev) => {
          ev.preventDefault();
          applySuggestion(s);
        });
        li.appendChild(btn);
        box.appendChild(li);
      });
      box.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }

    function applySuggestion(s) {
      if (field === "addressLine1") {
        street.value = s.street || s.label;
        addrPick.street = street.value.trim();
        if (s.city) {
          city.value = s.city;
          addrPick.city = s.city.trim();
        }
      } else {
        const pickStreet = s.street && !street.value.trim() ? s.street : null;
        if (pickStreet) {
          street.value = pickStreet;
          addrPick.street = pickStreet.trim();
        }
        city.value = s.city || s.label;
        addrPick.city = city.value.trim();
      }
      if (s.postalCode && postal) postal.value = s.postalCode;
      if (s.country && country) {
        setCountryValue(country, s.country);
        updateAddrHints();
      }
      box.hidden = true;
      input.setAttribute("aria-expanded", "false");
      validateProfileForm();
      // A newly picked city re-scopes an open street list to that city.
      if (field === "city" && street.value.trim().length >= 3 && !streetBox.hidden) {
        street.dispatchEvent(new Event("input"));
      }
      focusNext();
    }

    function onKey(ev) {
      if (box.hidden || current.length === 0) return;
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        ev.preventDefault();
        activeIndex =
          ev.key === "ArrowDown"
            ? (activeIndex + 1) % current.length
            : (activeIndex - 1 + current.length) % current.length;
        const btns = Array.from(box.querySelectorAll("button"));
        btns.forEach((b, i) => {
          b.classList.toggle("active", i === activeIndex);
          b.closest("li")?.setAttribute("aria-selected", i === activeIndex ? "true" : "false");
        });
        const prefix = field === "city" ? "city" : "addr";
        if (activeIndex >= 0)
          input.setAttribute("aria-activedescendant", `${prefix}-opt-${activeIndex}`);
        else input.removeAttribute("aria-activedescendant");
      } else if (ev.key === "Enter" && activeIndex >= 0) {
        ev.preventDefault();
        applySuggestion(current[activeIndex]);
      } else if (ev.key === "Escape") {
        box.hidden = true;
      }
    }
  }
}

function renderProfileView(p) {
  const values = document.getElementById("profile-values");
  SantaApp.clear(values);
  let shown = 0;
  for (const f of PROFILE_FIELDS) {
    if (p[f] == null || String(p[f]).trim() === "") continue;
    values.appendChild(SantaApp.el("dt", profileLabel(f)));
    values.appendChild(SantaApp.el("dd", String(p[f])));
    shown += 1;
  }
  if (shown === 0) {
    values.appendChild(SantaApp.el("dt", t("profile.shipping", null, "Shipping")));
    values.appendChild(SantaApp.el("dd", t("profile.noInfo", null, "No shipping info yet.")));
  }
}

export function renderProfile() {
  const p = storedProfile();
  if (!state.profilePrefilled && p) {
    fillProfileForm(p);
    state.profilePrefilled = true;
  }
  const editing = state.profileEditing || !profileHasValues(p);
  document.getElementById("profile-form").hidden = !editing;
  document.getElementById("profile-view").hidden = editing;
  document.getElementById("profile-cancel-btn").hidden = !profileHasValues(p);
  if (!editing) renderProfileView(p);
}

export function onProfileEdit() {
  state.profileEditing = true;
  SantaApp.setAlert(document.getElementById("profile-status"), null);
  SantaApp.setAlert(document.getElementById("profile-error"), null);
  renderProfile();
  // Focus management: the form now opens deep inside the unified directory
  // card, so move focus (and scroll) to its first field when the user opens it.
  document.getElementById("profile-form")?.elements?.addressLine1?.focus();
}

export function onProfileCancel() {
  const p = storedProfile();
  if (p) fillProfileForm(p);
  state.profileEditing = false;
  SantaApp.setAlert(document.getElementById("profile-error"), null);
  clearProfileFieldErrors();
  renderProfile();
}

export async function onProfileSave(ev, refresh) {
  ev.preventDefault();
  const form = ev.target;
  const err = document.getElementById("profile-error");
  const status = document.getElementById("profile-status");
  const fieldErrors = validateProfileForm();
  if (Object.keys(fieldErrors).length > 0) {
    SantaApp.setAlert(
      err,
      t("profile.fixFields", null, "Please fix the highlighted address fields."),
    );
    SantaApp.setAlert(status, null);
    return;
  }
  const payload = {};
  for (const f of PROFILE_FIELDS) {
    const input = form.elements[f];
    payload[f] = input && input.value.trim() ? input.value.trim() : null;
  }
  const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/profile`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    // 422: keep typed values, surface per-field details when present.
    const details = res.data?.details;
    if (details && typeof details === "object") {
      clearProfileFieldErrors();
      for (const [field, msg] of Object.entries(details)) setProfileFieldError(field, msg);
    }
    SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
    SantaApp.setAlert(status, null);
    return;
  }
  SantaApp.setAlert(err, null);
  SantaApp.setAlert(status, t("profile.saved", null, "Profile saved."));
  state.profileEditing = false;
  await refresh();
  state.profilePrefilled = true;
}
