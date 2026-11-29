/* Event detail page: facts, edit, roster/invite, exclusions, draw, giftee,
 * profile, wishlist, directory. Full re-fetch after mutations; no optimistic state. */
"use strict";

const state = {
  eventId: null,
  me: null,
  event: null, // detail payload incl. roster
  directory: [],
  wishlist: [],
  wishlistEditingId: null, // item.id with its inline edit form open (single-open)
  wishlistAdding: false, // true while the "new entry" draft row is open
  profilePrefilled: false,
  profileEditing: false,
  // Exclusion pairs, loaded from GET .../exclusions on every refresh.
  exclusions: [],
};

function t(key, vars, fallback) {
  try {
    if (typeof window !== "undefined" && window.SantaI18n) return window.SantaI18n.t(key, vars);
  } catch {
    /* ignore */
  }
  return fallback ?? key;
}

document.addEventListener("DOMContentLoaded", async () => {
  state.eventId = new URLSearchParams(window.location.search).get("id");
  state.me = await SantaApp.initHeader();
  if (!state.me) {
    document.getElementById("login-prompt").hidden = false;
    return;
  }
  if (!state.eventId) {
    showFatal(t("event.missingId", null, "Missing event id. Go back to the events list."));
    return;
  }
  wireForms();
  await refresh();
});

function showFatal(message) {
  const section = document.getElementById("event-section");
  section.hidden = false;
  SantaApp.setAlert(document.getElementById("event-error"), message);
}

function wireForms() {
  document.getElementById("edit-form").addEventListener("submit", onEditSubmit);
  document.getElementById("invite-search-form").addEventListener("submit", onInviteSearch);
  document.getElementById("exclusion-form").addEventListener("submit", onExclusionAdd);
  const drawBtn = document.getElementById("draw-btn");
  drawBtn.addEventListener("click", onDraw);
  document.getElementById("delete-btn").addEventListener("click", onDelete);
  document.getElementById("profile-form").addEventListener("submit", onProfileSave);
  document.getElementById("profile-edit-btn").addEventListener("click", onProfileEdit);
  document.getElementById("profile-cancel-btn").addEventListener("click", onProfileCancel);
  document.getElementById("wishlist-add-btn").addEventListener("click", onWishlistAddClick);
  initAddressAssist();
}

/** Re-fetch detail + directory + own wishlist, then re-render everything. */
async function refresh() {
  const err = document.getElementById("event-error");
  const detail = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}`);
  if (detail.status === 401) {
    showFatal(SantaApp.errorMessage("unauthorized"));
    return;
  }
  if (detail.status === 403 || detail.status === 404) {
    showFatal(SantaApp.errorMessage(SantaApp.apiError(detail)));
    return;
  }
  if (!detail.ok) {
    showFatal(SantaApp.errorMessage(SantaApp.apiError(detail)));
    return;
  }
  state.event = detail.data;
  SantaApp.setAlert(err, null);
  document.getElementById("event-section").hidden = false;

  // Directory + wishlist + exclusions load alongside; failures render inline, not fatal.
  const [dir, wish, excl] = await Promise.all([
    SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/participants`),
    SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/wishlist`),
    SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/exclusions`),
  ]);
  state.directory = dir.ok ? dir.data || [] : [];
  if (!dir.ok) {
    SantaApp.setAlert(
      document.getElementById("directory-error"),
      SantaApp.errorMessage(SantaApp.apiError(dir)),
    );
  } else {
    SantaApp.setAlert(document.getElementById("directory-error"), null);
  }
  state.wishlist = wish.ok ? wish.data || [] : [];
  state.exclusions = excl.ok ? excl.data?.exclusions || [] : [];

  renderFacts();
  renderEdit();
  renderDelete();
  renderRoster();
  renderExclusions();
  renderDraw();
  renderNav();
  await renderGiftee();
  renderProfile();
  renderWishlist();
  renderDirectory();
  applyPublishedPhoneOrder();
}

function renderDelete() {
  // Organiser-only, available in draft AND after the draw.
  const section = document.getElementById("delete-section");
  section.hidden = !isOrganiser();
  const card = document.getElementById("delete-card");
  if (card) card.hidden = !isOrganiser();
}

async function onDelete() {
  const err = document.getElementById("delete-error");
  if (
    !window.confirm(
      t("delete.confirm", null, "Delete this event and all its data? This cannot be undone."),
    )
  )
    return;
  const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
    return;
  }
  window.location.href = "/";
}

function isOrganiser() {
  // List endpoint reports role; detail does not — fall back to organiserId.
  return (
    state.event?.role === "organiser" ||
    (state.me && state.event && state.event.organiserId === state.me.id)
  );
}

function isDraft() {
  return state.event?.status === "draft";
}

function avatarFor(name) {
  const initial = (name || "?").trim().charAt(0).toUpperCase() || "?";
  return SantaApp.el("span", initial, { class: "avatar", "aria-hidden": "true" });
}

function renderFacts() {
  const e = state.event;
  const name = document.getElementById("event-name");
  SantaApp.clear(name);
  name.appendChild(document.createTextNode(e.name || t("events.unnamed", null, "(unnamed)")));
  // Hero badges: draft/drawn + organiser/member role.
  const badges = document.getElementById("event-badges");
  if (badges) {
    SantaApp.clear(badges);
    const statusBadge = SantaApp.el(
      "span",
      isDraft() ? t("event.badge.draft", null, "Draft") : t("event.badge.drawn", null, "Drawn"),
      {
        class: isDraft() ? "badge-draft" : "badge-drawn",
      },
    );
    badges.appendChild(statusBadge);
    const roleBadge = SantaApp.el(
      "span",
      isOrganiser()
        ? t("event.badge.organiser", null, "Organiser")
        : t("event.badge.member", null, "Member"),
      {
        class: isOrganiser() ? "badge-organiser" : "badge-member",
      },
    );
    badges.appendChild(roleBadge);
  }
  const facts = document.getElementById("event-facts");
  SantaApp.clear(facts);
  const dash = t("event.dash", null, "—");
  const rows = [
    [
      t("event.budget", null, "Budget"),
      e.budgetAmount != null ? `${e.budgetAmount} ${e.budgetCurrency || ""}`.trim() : dash,
    ],
    [t("event.description", null, "Description"), e.description || dash],
  ];
  for (const [k, v] of rows) {
    facts.appendChild(SantaApp.el("dt", k));
    facts.appendChild(SantaApp.el("dd", String(v)));
  }
}

function renderEdit() {
  const section = document.getElementById("edit-section");
  const show = isOrganiser(); // lifecycle-v2: title/details editable in draft + drawn
  section.hidden = !show;
  const card = document.getElementById("edit-card");
  if (card) card.hidden = !show;
  if (!show) return;
  const e = state.event;
  const form = document.getElementById("edit-form");
  if (form.dataset.loaded !== e.id) {
    form.elements.name.value = e.name || "";
    form.elements.description.value = e.description || "";
    form.elements.budgetAmount.value = e.budgetAmount ?? "";
    form.elements.budgetCurrency.value = e.budgetCurrency || "";
    form.dataset.loaded = e.id;
  }
}

async function onEditSubmit(ev) {
  ev.preventDefault();
  const form = ev.target;
  const err = document.getElementById("edit-error");
  const payload = {};
  const str = (f) => form.elements[f].value.trim();
  // Send all editable fields; blanks become null-cleared via empty string.
  payload.name = str("name");
  payload.description = str("description");
  if (form.elements.budgetAmount.value !== "")
    payload.budgetAmount = Number(form.elements.budgetAmount.value);
  if (str("budgetCurrency")) payload.budgetCurrency = str("budgetCurrency");
  const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    SantaApp.setAlert(err, null);
    form.dataset.loaded = "";
    await refresh(); // re-render updated facts
    return;
  }
  const code = SantaApp.apiError(res);
  if (code === "event_locked" || code === "already_drawn") {
    await refresh(); // refresh to the drawn state
    return;
  }
  // 422 validation_error: keep entered values, show inline error.
  SantaApp.setAlert(err, SantaApp.errorMessage(code));
}

function rosterName(id) {
  const m = (state.event.roster || []).find((r) => r.id === id);
  return m?.displayName || id;
}

function renderRoster() {
  const list = document.getElementById("roster-list");
  SantaApp.clear(list);
  for (const m of state.event.roster || []) {
    const li = SantaApp.el("li", null, { class: "roster-item" });
    li.appendChild(avatarFor(m.displayName || m.id));
    li.appendChild(SantaApp.el("span", m.displayName || m.id));
    if (state.event.organiserId === m.id) {
      li.appendChild(document.createTextNode(" "));
      li.appendChild(
        SantaApp.el("span", t("roster.organiserTag", null, "Organiser"), {
          class: "badge-organiser",
        }),
      );
    }
    if (isOrganiser() && isDraft()) {
      li.appendChild(document.createTextNode(" "));
      const btn = SantaApp.el("button", t("roster.remove", null, "Remove"), {
        type: "button",
        "data-user": m.id,
        class: "btn-secondary btn-small",
      });
      btn.addEventListener("click", () => onRosterRemove(m.id));
      li.appendChild(btn);
    }
    list.appendChild(li);
  }
  document.getElementById("invite-block").hidden = !(isOrganiser() && isDraft());
  const inviteCard = document.getElementById("invite-card");
  if (inviteCard) inviteCard.hidden = !(isOrganiser() && isDraft());
  document.getElementById("exclusions-section").hidden = !(isOrganiser() && isDraft());
  const exclusionsCard = document.getElementById("exclusions-card");
  if (exclusionsCard) exclusionsCard.hidden = !(isOrganiser() && isDraft());
  // Roster is replaced by the directory once published.
  const rosterCard = document.getElementById("roster-card");
  if (rosterCard) rosterCard.hidden = !isDraft();
  if (isOrganiser() && isDraft()) void loadInviteList("");
}

async function onRosterRemove(userId) {
  // Path-param form, no body (per spec).
  await SantaApp.api(
    `/api/v1/events/${encodeURIComponent(state.eventId)}/participants/${encodeURIComponent(userId)}`,
    { method: "DELETE" },
  );
  await refresh();
}

async function onInviteSearch(ev) {
  ev.preventDefault();
  await loadInviteList(ev.target.elements.q.value.trim());
}

/** List users available to invite (empty query = recent users); roster members are flagged. */
async function loadInviteList(q) {
  const err = document.getElementById("invite-error");
  const res = await SantaApp.api(`/api/v1/users${q ? `?search=${encodeURIComponent(q)}` : ""}`);
  const box = document.getElementById("invite-results");
  SantaApp.clear(box);
  if (!res.ok) {
    SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
    return;
  }
  SantaApp.setAlert(err, null);
  const onRoster = new Set((state.event.roster || []).map((r) => r.id));
  for (const u of res.data || []) {
    const li = SantaApp.el("li", null, { class: "roster-item" });
    li.appendChild(avatarFor(u.displayName || u.id));
    li.appendChild(SantaApp.el("span", u.displayName || u.id));
    if (!onRoster.has(u.id)) {
      li.appendChild(document.createTextNode(" "));
      const btn = SantaApp.el("button", t("invite.add", null, "Add"), {
        type: "button",
        "data-user": u.id,
        class: "btn-primary btn-small",
      });
      btn.addEventListener("click", () => onInviteAdd(u.id));
      li.appendChild(btn);
    } else {
      li.appendChild(document.createTextNode(t("roster.already", null, " (already in roster)")));
    }
    box.appendChild(li);
  }
  if ((res.data || []).length === 0)
    box.appendChild(SantaApp.el("li", t("invite.noUsers", null, "No users found.")));
}

async function onInviteAdd(userId) {
  const err = document.getElementById("invite-error");
  const res = await SantaApp.api(
    `/api/v1/events/${encodeURIComponent(state.eventId)}/participants`,
    { method: "POST", body: JSON.stringify({ userId }) },
  );
  if (!res.ok && res.status !== 201) {
    SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
    return;
  }
  SantaApp.setAlert(err, null);
  await refresh();
}

function renderExclusions() {
  const section = document.getElementById("exclusions-section");
  const card = document.getElementById("exclusions-card");
  if (card) card.hidden = section.hidden;
  if (section.hidden) return;
  const list = document.getElementById("exclusions-list");
  SantaApp.clear(list);
  for (const x of state.exclusions) {
    const giver = x.giverDisplayName || rosterName(x.giverId);
    const recipient = x.recipientDisplayName || rosterName(x.recipientId);
    // De-dupe the mirror row of a mutual pair (backend returns both directions).
    if (x.mutual && String(x.giverId) > String(x.recipientId)) continue;
    const li = SantaApp.el("li", null, { class: "roster-item" });
    const arrow = x.mutual ? "↔" : "↛";
    li.appendChild(SantaApp.el("span", `${giver} `));
    li.appendChild(
      SantaApp.el("span", ` ${arrow} `, { class: x.mutual ? "pill pill-mutual" : "pill" }),
    );
    li.appendChild(SantaApp.el("span", ` ${recipient}`));
    if (x.mutual)
      li.appendChild(
        SantaApp.el("span", t("exclusions.mutualTag", null, " mutual"), {
          class: "pill pill-mutual",
        }),
      );
    li.appendChild(document.createTextNode(" "));
    const btn = SantaApp.el("button", t("roster.remove", null, "Remove"), {
      type: "button",
      class: "btn-secondary btn-small",
    });
    btn.addEventListener("click", () => onExclusionRemove(x));
    li.appendChild(btn);
    list.appendChild(li);
  }
  // Populate selects from the roster.
  const form = document.getElementById("exclusion-form");
  for (const name of ["giver", "recipient"]) {
    const sel = form.elements[name];
    SantaApp.clear(sel);
    for (const m of state.event.roster || []) {
      sel.appendChild(SantaApp.el("option", m.displayName || m.id));
      sel.lastChild.value = m.id;
    }
  }
}

async function onExclusionAdd(ev) {
  ev.preventDefault();
  const form = ev.target;
  const err = document.getElementById("exclusion-error");
  const giverId = form.elements.giver.value;
  const recipientId = form.elements.recipient.value;
  const mutual = form.elements.mutual.checked;
  if (!giverId || !recipientId) {
    SantaApp.setAlert(
      err,
      t("exclusions.pickTwo", null, "Pick two participants for the exclusion."),
    );
    return;
  }
  if (giverId === recipientId) {
    // Self-gifts are already impossible (every draw is a derangement).
    SantaApp.setAlert(
      err,
      t(
        "exclusions.self",
        null,
        "Someone cannot be excluded with themselves — nobody ever gifts themselves.",
      ),
    );
    return;
  }
  const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/exclusions`, {
    method: "POST",
    body: JSON.stringify({ giverId, recipientId, mutual }),
  });
  if (res.status !== 201) {
    SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
    return;
  }
  SantaApp.setAlert(err, null);
  await reloadExclusions();
}

async function reloadExclusions() {
  const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/exclusions`);
  if (res.ok) state.exclusions = res.data?.exclusions || [];
  renderExclusions();
}

async function onExclusionRemove(x) {
  const err = document.getElementById("exclusion-error");
  const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/exclusions`, {
    method: "DELETE",
    body: JSON.stringify({
      giverId: x.giverId,
      recipientId: x.recipientId,
      mutual: x.mutual !== false,
    }),
  });
  if (!res.ok) {
    SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
    return;
  }
  SantaApp.setAlert(err, null);
  await reloadExclusions();
}

function renderDraw() {
  // lifecycle-v2: Publish & draw — organiser + draft only. No "published"
  // banner card: the directory + drawn badge signal the published state.
  const section = document.getElementById("draw-section");
  const card = document.getElementById("draw-card");
  const draft = isOrganiser() && isDraft();
  section.hidden = !draft;
  if (card) card.hidden = !draft;
  const status = document.getElementById("draw-status");
  if (status && draft) {
    const n = (state.event.roster || []).length;
    const x = state.exclusions.length;
    let msg;
    if (n < 2) {
      msg = t(
        "draw.needTwo",
        { n },
        `Add at least 2 participants to publish — currently ${n}. Publish is disabled until then.`,
      );
    } else {
      msg = t(
        "draw.ready",
        { n, s: n === 1 ? "" : "s" },
        `Ready to publish with ${n} participant${n === 1 ? "" : "s"}`,
      );
      if (x) {
        try {
          msg += window.SantaI18n
            ? window.SantaI18n.tc("draw.readyExcl", x, { x })
            : ` and ${x} exclusion${x === 1 ? "" : "s"}`;
        } catch {
          msg += ` and ${x} exclusion${x === 1 ? "" : "s"}`;
        }
      }
      msg += t(
        "draw.readyTail",
        null,
        ". Publishing generates the matches and reveals the event to participants.",
      );
    }
    SantaApp.clear(status);
    status.hidden = false;
    status.className = "banner-info";
    status.appendChild(document.createTextNode(msg));
    const btn = document.getElementById("draw-btn");
    if (btn) btn.disabled = n < 2;
  }
}

// Anchor nav + sections follow the lifecycle: draft shows Roster + Exclusions
// (publish lives in its card, no nav entry); drawn shows
// Giftee + Profile + Wishlist + Directory. Draft hides the post-publish
// sections entirely; drawn hides the draft cards (see renderRoster/renderDraw).
function renderNav() {
  const draft = isDraft();
  const show = (id, visible) => {
    const el = document.getElementById(id);
    if (el) el.hidden = !visible;
  };
  show("nav-roster", draft);
  show("nav-exclusions", draft);
  show("nav-giftee", !draft);
  show("nav-profile", !draft);
  show("nav-wishlist", !draft);
  show("nav-directory", !draft);
  show("giftee-card", !draft);
  show("profile-card", !draft);
  show("wishlist-card", !draft);
  show("directory-card", !draft);
}

// Published order: Participants directory sits between the
// friends visual and the party visual. Draft keeps the static
// HTML order (directory after the wishlist divider).
function applyPublishedPhoneOrder() {
  const dirCard = document.getElementById("directory-card");
  const anchor =
    document.getElementById("shipping-wrap") || document.getElementById("party-visual");
  const deleteCard = document.getElementById("delete-card");
  if (!dirCard || !anchor || !deleteCard) return;
  if (!isDraft()) {
    if (dirCard.nextElementSibling !== anchor) anchor.parentNode.insertBefore(dirCard, anchor);
  } else if (dirCard.nextElementSibling !== deleteCard) {
    deleteCard.parentNode.insertBefore(dirCard, deleteCard);
  }
}

async function onDraw() {
  const err = document.getElementById("draw-error");
  const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/publish`, {
    method: "POST",
  });
  if (res.ok) {
    SantaApp.setAlert(err, null);
    await refresh(); // status flips to drawn; roster/invite/exclusions/publish hide
    return;
  }
  const code = SantaApp.apiError(res);
  if (code === "already_drawn") {
    await refresh(); // refresh to drawn state instead of crashing
    return;
  }
  if (code === "draw_impossible") {
    const msg = describeImpossibleDraw(res.data);
    SantaApp.setAlert(err, msg);
    const status = document.getElementById("draw-status");
    if (status) {
      SantaApp.clear(status);
      status.hidden = false;
      status.className = "banner-warn";
      status.appendChild(document.createTextNode(msg));
    }
    return;
  }
  // Other errors: banner, stay on draft.
  SantaApp.setAlert(err, SantaApp.errorMessage(code));
}

/** Human-readable explanation of a 422 draw_impossible payload. */
function describeImpossibleDraw(data) {
  const n = data?.participantCount;
  const pairs = data?.exclusions || state.exclusions;
  const names = (pairs || []).map((x) => {
    const g = x.giverDisplayName || rosterName(x.giverId);
    const r = x.recipientDisplayName || rosterName(x.recipientId);
    const bothWays =
      x.mutual ||
      (pairs || []).some((y) => y.giverId === x.recipientId && y.recipientId === x.giverId);
    return bothWays && String(x.giverId) > String(x.recipientId)
      ? null
      : `${g} ${bothWays ? "↔" : "↛"} ${r}`;
  });
  const unique = [...new Set(names.filter(Boolean))];
  let msg =
    typeof n === "number"
      ? t("draw.impossibleShort", { n }, `No valid draw with ${n} participants`)
      : t("draw.impossibleShortNoN", null, "No valid draw");
  if (unique.length)
    msg += t(
      "draw.impossibleGiven",
      { list: unique.join("; ") },
      ` given these exclusions: ${unique.join("; ")}`,
    );
  msg += t(
    "draw.impossibleTail",
    null,
    ". Nobody can gift themselves, so tight exclusions in a small group can block every combination — remove or loosen a pair and try again.",
  );
  return msg;
}

async function renderGiftee() {
  const text = document.getElementById("giftee-text");
  const note = document.getElementById("giftee-blind-note");
  SantaApp.clear(text);
  const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/my-giftee`);
  if (res.ok) {
    // Revealed state: festive centered card content.
    const gifteeName = res.data.giftee?.displayName || res.data.giftee?.id || "?";
    text.appendChild(avatarFor(gifteeName));
    text.appendChild(
      document.createTextNode(
        t("giftee.yours", { name: gifteeName }, `Your giftee: ${gifteeName} 🎁`),
      ),
    );
    text.className = "banner-success";
    if (note) note.hidden = false; // blind-organiser notice: organisers see only their own giftee
    return;
  }
  const code = SantaApp.apiError(res);
  if (code === "not_drawn") {
    // Waiting state.
    text.appendChild(document.createTextNode(`${SantaApp.errorMessage("not_drawn")} 🎄`));
    text.className = "banner-info";
    if (note) note.hidden = true;
    return;
  }
  text.className = "";
  text.appendChild(document.createTextNode(SantaApp.errorMessage(code)));
  if (note) note.hidden = true;
}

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

function initAddressAssist() {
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

function renderProfile() {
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

function onProfileEdit() {
  state.profileEditing = true;
  SantaApp.setAlert(document.getElementById("profile-status"), null);
  SantaApp.setAlert(document.getElementById("profile-error"), null);
  renderProfile();
}

function onProfileCancel() {
  const p = storedProfile();
  if (p) fillProfileForm(p);
  state.profileEditing = false;
  SantaApp.setAlert(document.getElementById("profile-error"), null);
  clearProfileFieldErrors();
  renderProfile();
}

async function onProfileSave(ev) {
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

function renderWishlist() {
  const list = document.getElementById("wishlist-list");
  SantaApp.clear(list);
  const addBtn = document.getElementById("wishlist-add-btn");
  if (addBtn) addBtn.hidden = state.wishlistAdding;
  if (state.wishlist.length === 0 && !state.wishlistAdding) {
    list.appendChild(
      SantaApp.el("li", t("wishlist.empty", null, "No wishes yet — add your first idea above."), {
        class: "wish-empty",
      }),
    );
    return;
  }
  state.wishlist.forEach((item) => {
    const editing = state.wishlistEditingId === item.id;
    const li = SantaApp.el("li", null, { class: editing ? "wish-item editing" : "wish-item" });
    const main = SantaApp.el("div", null, { class: "wish-main" });
    const labelWrap = SantaApp.el("div", null, { class: "wish-label" });
    labelWrap.appendChild(
      SantaApp.el("span", item.label, { class: "wish-name", title: item.label }),
    );
    main.appendChild(labelWrap);

    const actions = SantaApp.el("div", null, { class: "wish-actions" });
    const link = wishlistUrlLink(item.url, item.label);
    if (link) actions.appendChild(link);
    const editBtn = SantaApp.el("button", t("wishlist.edit", null, "Edit"), {
      type: "button",
      class: editing ? "wish-btn active" : "wish-btn",
    });
    editBtn.addEventListener("click", () => {
      state.wishlistEditingId = editing ? null : item.id;
      renderWishlist();
    });
    const delBtn = SantaApp.el("button", t("wishlist.delete", null, "Delete"), {
      type: "button",
      class: "wish-delete",
    });
    delBtn.addEventListener("click", () => onWishlistDelete(item));
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    main.appendChild(actions);
    li.appendChild(main);

    if (editing) li.appendChild(buildWishlistEditForm(item));
    list.appendChild(li);
  });
  if (state.wishlistAdding) {
    list.appendChild(buildWishlistDraftRow());
    const input = document.getElementById("new-wish-label");
    if (input) input.focus();
  }
}

/** Icon link opening a wishlist URL; null when absent or not http(s). */
function wishlistUrlLink(url, label) {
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

function buildWishlistEditForm(item) {
  const form = SantaApp.el("form", null, { class: "wish-edit-form" });
  const labelWrap = SantaApp.el("label", t("wishlist.label", null, "Label"));
  const label = SantaApp.el("input", null, { name: "label", value: item.label, maxlength: "300" });
  labelWrap.appendChild(label);
  const urlWrap = SantaApp.el("label", t("wishlist.url", null, "URL"));
  const url = SantaApp.el("input", null, { name: "url", maxlength: "2000" });
  url.value = item.url || "";
  urlWrap.appendChild(url);
  const actions = SantaApp.el("div", null, { class: "wish-edit-actions" });
  const save = SantaApp.el("button", t("wishlist.save", null, "Save"), {
    type: "submit",
    class: "btn-primary",
  });
  const cancel = SantaApp.el("button", t("wishlist.cancel", null, "Cancel"), {
    type: "button",
    class: "wish-cancel",
  });
  cancel.addEventListener("click", () => {
    state.wishlistEditingId = null;
    renderWishlist();
  });
  actions.appendChild(save);
  actions.appendChild(cancel);
  form.appendChild(labelWrap);
  form.appendChild(urlWrap);
  form.appendChild(actions);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const err = document.getElementById("wishlist-error");
    const payload = { label: label.value.trim() };
    payload.url = url.value.trim() || null;
    const res = await SantaApp.api(
      `/api/v1/events/${encodeURIComponent(state.eventId)}/wishlist/${encodeURIComponent(item.id)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    );
    if (!res.ok) {
      SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
      return;
    }
    SantaApp.setAlert(err, null);
    state.wishlistEditingId = null;
    await refresh();
  });
  return form;
}

function onWishlistAddClick() {
  if (state.wishlistAdding) return;
  SantaApp.setAlert(document.getElementById("wishlist-error"), null);
  state.wishlistAdding = true;
  renderWishlist();
}

/** Draft "new entry" row: empty inputs with Save (POST) / Cancel (discard). */
function buildWishlistDraftRow() {
  const li = SantaApp.el("li", null, { class: "wish-item editing" });
  const main = SantaApp.el("div", null, { class: "wish-main" });
  const labelWrap = SantaApp.el("div", null, { class: "wish-label" });
  labelWrap.appendChild(
    SantaApp.el("span", t("wishlist.newWish", null, "New wish"), { class: "wish-name hint" }),
  );
  main.appendChild(labelWrap);
  li.appendChild(main);

  const form = SantaApp.el("form", null, { class: "wish-edit-form" });
  const labelWrapInput = SantaApp.el("label", t("wishlist.labelRequired", null, "Label*"));
  const label = SantaApp.el("input", null, {
    name: "label",
    id: "new-wish-label",
    maxlength: "300",
    placeholder: t("wishlist.labelPh", null, "A gift idea, max 300"),
    autocomplete: "off",
  });
  label.setAttribute("required", "");
  labelWrapInput.appendChild(label);
  const urlWrapInput = SantaApp.el("label", t("wishlist.urlOptional", null, "URL (optional)"));
  const url = SantaApp.el("input", null, {
    name: "url",
    id: "new-wish-url",
    maxlength: "2000",
    placeholder: t("wishlist.urlPh", null, "https://…"),
    inputmode: "url",
    autocomplete: "off",
  });
  urlWrapInput.appendChild(url);
  const actions = SantaApp.el("div", null, { class: "wish-edit-actions" });
  const save = SantaApp.el("button", t("wishlist.save", null, "Save"), {
    type: "submit",
    class: "btn-primary",
  });
  const cancel = SantaApp.el("button", t("wishlist.cancel", null, "Cancel"), {
    type: "button",
    class: "wish-cancel",
  });
  cancel.addEventListener("click", () => {
    state.wishlistAdding = false;
    SantaApp.setAlert(document.getElementById("wishlist-error"), null);
    renderWishlist();
  });
  actions.appendChild(save);
  actions.appendChild(cancel);
  form.appendChild(labelWrapInput);
  form.appendChild(urlWrapInput);
  form.appendChild(actions);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const err = document.getElementById("wishlist-error");
    if (!label.value.trim()) {
      SantaApp.setAlert(err, t("wishlist.needLabel", null, "Please give your wish a label."));
      label.focus();
      return;
    }
    const payload = { label: label.value.trim() };
    if (url.value.trim()) payload.url = url.value.trim();
    const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/wishlist`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (res.status !== 201) {
      SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
      return;
    }
    SantaApp.setAlert(err, null);
    state.wishlistAdding = false;
    state.wishlistEditingId = null;
    await refresh();
  });
  li.appendChild(form);
  return li;
}

async function onWishlistDelete(item) {
  const err = document.getElementById("wishlist-error");
  const res = await SantaApp.api(
    `/api/v1/events/${encodeURIComponent(state.eventId)}/wishlist/${encodeURIComponent(item.id)}`,
    { method: "DELETE" },
  );
  if (!res.ok) {
    SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
    return;
  }
  SantaApp.setAlert(err, null);
  state.wishlistEditingId = null;
  await refresh();
}

const DIR_AVATAR_VARIANTS = ["avatar-mint", "avatar-warm", "avatar-berry"];
const DIR_WISH_PREVIEW = 4;

function dirInitials(name) {
  const words = (name || "?").trim().split(/\s+/).filter(Boolean);
  const picks = words.slice(0, 2).map((w) => w.charAt(0).toUpperCase());
  return picks.length ? picks.join("") : "?";
}

function renderDirectory() {
  const list = document.getElementById("directory-list");
  SantaApp.clear(list);
  // Privacy: directory payload carries names, profiles, wishlists only — never assignments.
  if (state.directory.length === 0) {
    list.appendChild(SantaApp.el("li", t("directory.none", null, "No participants yet.")));
    return;
  }
  state.directory.forEach((m, idx) => {
    const name = m.displayName || m.userId;
    const li = SantaApp.el("li", null, { class: "dir-card" });

    const head = SantaApp.el("div", null, { class: "dir-head" });
    const idWrap = SantaApp.el("div", null, { class: "dir-id" });
    const avatar = SantaApp.el("div", dirInitials(name), {
      class: `avatar avatar-lg ${DIR_AVATAR_VARIANTS[idx % DIR_AVATAR_VARIANTS.length]}`,
      role: "img",
      "aria-label": name,
    });
    idWrap.appendChild(avatar);
    const nameWrap = SantaApp.el("div", null, {});
    nameWrap.appendChild(SantaApp.el("h3", name, { class: "dir-name" }));
    const p = m.profile || {};
    idWrap.appendChild(nameWrap);
    head.appendChild(idWrap);
    if (state.event && state.event.organiserId === m.userId) {
      head.appendChild(
        SantaApp.el("span", t("directory.organiser", null, "organiser"), {
          class: "badge-organiser-outline",
        }),
      );
    }
    li.appendChild(head);

    // Shipping profile section (always shown; empty state when blank).
    const ship = SantaApp.el("div", null, { class: "dir-block" });
    ship.appendChild(
      SantaApp.el("span", t("directory.shipping", null, "Shipping profile"), {
        class: "dir-section-label",
      }),
    );
    const addrParts = [
      p.addressLine1,
      [p.postalCode, p.city].filter(Boolean).join(" "),
      p.country,
    ].filter(Boolean);
    if (addrParts.length === 0) {
      ship.appendChild(
        SantaApp.el("p", t("directory.noShip", null, "No shipping info yet."), {
          class: "dir-empty",
        }),
      );
    } else {
      ship.appendChild(SantaApp.el("p", addrParts.join(", "), { class: "dir-addr" }));
      const contact = [p.phone, p.notes].filter(Boolean).join(" • ");
      if (contact) ship.appendChild(SantaApp.el("p", contact, { class: "dir-meta" }));
    }
    li.appendChild(ship);

    // Wishlist section (gold bullets; expandable past the preview limit).
    const wishBlock = SantaApp.el("div", null, { class: "dir-block" });
    wishBlock.appendChild(
      SantaApp.el("span", t("directory.wishlist", null, "Wishlist"), {
        class: "dir-section-label",
      }),
    );
    const wishes = m.wishlist || [];
    if (wishes.length === 0) {
      wishBlock.appendChild(
        SantaApp.el("p", t("directory.noWish", null, "No wishlist yet."), { class: "dir-empty" }),
      );
    } else {
      const ul = SantaApp.el("ul", null, { class: "dir-wishes" });
      const extras = [];
      wishes.forEach((w, i) => {
        const row = SantaApp.el("li", null, {});
        row.appendChild(SantaApp.el("span", "•", { class: "dir-bullet", "aria-hidden": "true" }));
        row.appendChild(SantaApp.el("span", w.label));
        const link = wishlistUrlLink(w.url, w.label);
        if (link) row.appendChild(link);
        if (i >= DIR_WISH_PREVIEW) {
          row.hidden = true;
          extras.push(row);
        }
        ul.appendChild(row);
      });
      wishBlock.appendChild(ul);
      if (extras.length > 0) {
        const toggle = SantaApp.el(
          "button",
          t("directory.more", { n: extras.length }, `+${extras.length} more`),
          {
            type: "button",
            class: "dir-toggle",
          },
        );
        toggle.addEventListener("click", () => {
          const collapsed = extras[0].hidden;
          for (const row of extras) row.hidden = !collapsed;
          SantaApp.clear(toggle);
          toggle.appendChild(
            document.createTextNode(
              collapsed
                ? t("directory.less", null, "Show less")
                : t("directory.more", { n: extras.length }, `+${extras.length} more`),
            ),
          );
        });
        wishBlock.appendChild(toggle);
      }
    }
    li.appendChild(wishBlock);

    list.appendChild(li);
  });
}
