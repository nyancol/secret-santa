/* My wishlist: list + inline edit + draft-row add + delete. */
import { state } from "./state.js";
import { wishlistUrlLink, t } from "./shared.js";
import { isOwnReceiptConfirmed } from "./receipt.js";

export function renderWishlist(refresh, focusEdit = false) {
  const list = document.getElementById("wishlist-list");
  const locked = isOwnReceiptConfirmed();
  if (locked) {
    state.wishlistAdding = false;
    state.wishlistEditingId = null;
  }
  const section = document.getElementById("wishlist-section");
  if (section) section.classList.toggle("wishlist-locked", locked);
  const note = document.getElementById("wishlist-locked-note");
  if (note) {
    note.hidden = !locked;
    if (locked) {
      note.textContent = t(
        "wishlist.lockedNote",
        null,
        "Your gift is marked as received — your wishlist is now read-only.",
      );
    }
  }
  SantaApp.clear(list);
  const addBtn = document.getElementById("wishlist-add-btn");
  if (addBtn) addBtn.hidden = locked || state.wishlistAdding;
  const addWrap = section ? section.querySelector(".wish-add-wrap") : null;
  if (addWrap) addWrap.hidden = locked;
  if (state.wishlist.length === 0 && !state.wishlistAdding) {
    list.appendChild(
      SantaApp.el("li", t("wishlist.empty", null, "No wishes yet — add your first idea above."), {
        class: "wish-empty",
      }),
    );
  } else {
    state.wishlist.forEach((item) => {
      const editing = !locked && state.wishlistEditingId === item.id;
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
      if (!locked) {
        const editBtn = SantaApp.el("button", t("wishlist.edit", null, "Edit"), {
          type: "button",
          class: editing ? "wish-btn active" : "wish-btn",
        });
        editBtn.addEventListener("click", () => {
          state.wishlistEditingId = editing ? null : item.id;
          // Focus the edit form only when opening it (see renderWishlist focusEdit).
          renderWishlist(refresh, !editing);
        });
        const delBtn = SantaApp.el("button", t("wishlist.delete", null, "Delete"), {
          type: "button",
          class: "wish-delete",
        });
        delBtn.addEventListener("click", () => onWishlistDelete(item, refresh));
        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
      }
      main.appendChild(actions);
      li.appendChild(main);

      if (editing) li.appendChild(buildWishlistEditForm(item, refresh));
      list.appendChild(li);
      // Focus management: after insertion (focus() is a no-op on detached
      // nodes) and only on the open path — plain refresh() re-renders must
      // never steal focus into the editor.
      if (editing && focusEdit) {
        li.querySelector(".wish-edit-form input[name=label]")?.focus();
      }
    });
    if (state.wishlistAdding) {
      list.appendChild(buildWishlistDraftRow(refresh));
      const input = document.getElementById("new-wish-label");
      if (input) input.focus();
    }
  }
  renderSponsoredCard(refresh);
}

function sponsoredDomain(url) {
  if (!url) return "";
  try {
    const u = new URL(url);
    return u.hostname + (u.pathname !== "/" ? u.pathname : "");
  } catch {
    return url;
  }
}

export function renderSponsoredCard(refresh) {
  const section = document.getElementById("wishlist-section");
  if (!section) return;
  const existing = document.getElementById("sponsored-pick-card");
  if (existing) existing.remove();
  const pick = state.sponsoredPick;
  if (!pick || isOwnReceiptConfirmed()) return;
  const addWrap = section.querySelector(".wish-add-wrap");
  const card = SantaApp.el("div", null, { id: "sponsored-pick-card", class: "sponsored-card" });
  const info = SantaApp.el("div", null, { class: "sponsored-info" });
  const top = SantaApp.el("div", null, { class: "sponsored-top" });
  top.appendChild(
    SantaApp.el("span", t("wishlist.sponsoredBadge", null, "Sponsored"), {
      class: "sponsored-pill",
    }),
  );
  info.appendChild(top);
  const main = SantaApp.el("div", null, { class: "sponsored-main" });
  main.appendChild(
    SantaApp.el("span", pick.label, { class: "sponsored-title", title: pick.label }),
  );
  if (pick.url) {
    let domain = sponsoredDomain(pick.url);
    let link = null;
    try {
      const u = new URL(pick.url);
      if (u.protocol === "https:") {
        link = document.createElement("a");
        link.href = u.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.className = "sponsored-link";
        link.textContent = `(${domain}) ↗`;
        link.setAttribute(
          "aria-label",
          t("wishlist.openLink", { label: pick.label }, `Open link for ${pick.label}`),
        );
      }
    } catch {
      link = null;
    }
    if (link) main.appendChild(link);
  }
  info.appendChild(main);
  card.appendChild(info);
  const btn = SantaApp.el("button", t("wishlist.sponsoredAdd", null, "+ Add to wishlist"), {
    type: "button",
    class: "sponsored-add-btn",
  });
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    const err = document.getElementById("wishlist-error");
    const res = await SantaApp.api(
      `/api/v1/events/${encodeURIComponent(state.eventId)}/wishlist/from-sponsored/${encodeURIComponent(pick.id)}`,
      { method: "POST" },
    );
    if (res.status !== 201) {
      SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
      btn.disabled = false;
      return;
    }
    SantaApp.setAlert(err, null);
    state.wishlistAdding = false;
    state.wishlistEditingId = null;
    await refresh();
  });
  card.appendChild(btn);
  if (addWrap) section.insertBefore(card, addWrap);
  else section.appendChild(card);
}

function buildWishlistEditForm(item, refresh) {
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
    renderWishlist(refresh);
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

export function onWishlistAddClick(refresh) {
  if (state.wishlistAdding || isOwnReceiptConfirmed()) return;
  SantaApp.setAlert(document.getElementById("wishlist-error"), null);
  state.wishlistAdding = true;
  renderWishlist(refresh);
}

/** Draft "new entry" row: empty inputs with Save (POST) / Cancel (discard). */
function buildWishlistDraftRow(refresh) {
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
    renderWishlist(refresh);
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

export async function onWishlistDelete(item, refresh) {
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
