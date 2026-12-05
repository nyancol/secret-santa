/* Event detail page boot: wire forms, fetch state, re-render everything.
 * Full re-fetch after mutations; no optimistic state.
 * SantaApp (/app.js) and SantaAddress (/address.js) are classic-script globals
 * loaded before this module (see event.html script order). */
import { state } from "./state.js";
import { t } from "./shared.js";
import { renderFacts, renderEdit, renderDelete, onEditSubmit, onDelete } from "./facts.js";
import { renderRoster, onInviteSearch } from "./roster.js";
import { renderExclusions, onExclusionAdd } from "./exclusions.js";
import { renderDraw, renderNav, renderGiftee, onDraw, applyPublishedPhoneOrder } from "./draw.js";
import {
  renderProfile,
  onProfileEdit,
  onProfileCancel,
  onProfileSave,
  initAddressAssist,
} from "./profile.js";
import { renderWishlist, onWishlistAddClick } from "./wishlist.js";
import { renderDirectory } from "./directory.js";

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
  document
    .getElementById("edit-form")
    .addEventListener("submit", (ev) => onEditSubmit(ev, refresh));
  document
    .getElementById("invite-search-form")
    .addEventListener("submit", (ev) => onInviteSearch(ev, refresh));
  document.getElementById("exclusion-form").addEventListener("submit", onExclusionAdd);
  document.getElementById("draw-btn").addEventListener("click", () => onDraw(refresh));
  document.getElementById("delete-btn").addEventListener("click", onDelete);
  document
    .getElementById("profile-form")
    .addEventListener("submit", (ev) => onProfileSave(ev, refresh));
  document.getElementById("profile-edit-btn").addEventListener("click", onProfileEdit);
  document.getElementById("profile-cancel-btn").addEventListener("click", onProfileCancel);
  document
    .getElementById("wishlist-add-btn")
    .addEventListener("click", () => onWishlistAddClick(refresh));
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

  // Directory + wishlist + exclusions + sponsored pick load alongside; failures render inline, not fatal.
  const [dir, wish, excl, pick] = await Promise.all([
    SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/participants`),
    SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/wishlist`),
    SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/exclusions`),
    SantaApp.api(`/api/v1/sponsored-items`),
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
  state.sponsoredPick =
    pick.ok && pick.data && Array.isArray(pick.data.items) && pick.data.items.length > 0
      ? pick.data.items[0]
      : null;

  renderFacts();
  renderEdit();
  renderDelete();
  renderRoster(refresh);
  renderExclusions();
  renderDraw();
  renderNav();
  await renderGiftee();
  renderProfile();
  renderWishlist(refresh);
  renderDirectory();
  applyPublishedPhoneOrder();
}
