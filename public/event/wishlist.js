/* My wishlist: list + inline edit + draft-row add + delete. */
import { state } from "./state.js";
import { wishlistUrlLink, t } from "./shared.js";

export function renderWishlist(refresh) {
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
      renderWishlist(refresh);
    });
    const delBtn = SantaApp.el("button", t("wishlist.delete", null, "Delete"), {
      type: "button",
      class: "wish-delete",
    });
    delBtn.addEventListener("click", () => onWishlistDelete(item, refresh));
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    main.appendChild(actions);
    li.appendChild(main);

    if (editing) li.appendChild(buildWishlistEditForm(item, refresh));
    list.appendChild(li);
  });
  if (state.wishlistAdding) {
    list.appendChild(buildWishlistDraftRow(refresh));
    const input = document.getElementById("new-wish-label");
    if (input) input.focus();
  }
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
  if (state.wishlistAdding) return;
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
