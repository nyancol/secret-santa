/* Gift receipt UI: own confirm/message/photo/revert controls + read-only
 * receipt content on participant cards. All user content is rendered as text. */
import { state } from "./state.js";
import { t } from "./shared.js";

const MAX_MESSAGE = 500;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PHOTOS = 5;

export function ownReceipt() {
  if (!state.me) return null;
  const me = state.directory.find((d) => d.userId === state.me.id);
  return (me && me.receipt) || null;
}

export function isOwnReceiptConfirmed() {
  return Boolean(ownReceipt());
}

function apiErrorMessage(res) {
  return SantaApp.errorMessage(SantaApp.apiError(res));
}

async function uploadPhotoFile(eventId, file) {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`/api/v1/events/${encodeURIComponent(eventId)}/receipt/photos`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, ok: res.ok, data };
}

function buildPhotoFigure(photo, removeHandler) {
  const fig = SantaApp.el("figure", null, { class: "receipt-photo" });
  const img = SantaApp.el("img", null, {
    src: photo.url,
    alt: t("receipt.photoAlt", null, "Gift photo"),
    loading: "lazy",
  });
  const link = SantaApp.el("a", null, {
    href: photo.url,
    target: "_blank",
    rel: "noopener noreferrer",
    class: "receipt-photo-link",
    "aria-label": t("receipt.openPhoto", null, "Open photo"),
  });
  link.appendChild(img);
  fig.appendChild(link);
  if (removeHandler) {
    const removeLabel = t("receipt.removePhoto", null, "Remove photo");
    const rm = SantaApp.el("button", "×", {
      type: "button",
      class: "receipt-photo-remove",
      "aria-label": removeLabel,
      title: removeLabel,
    });
    rm.addEventListener("click", () => removeHandler(rm));
    fig.appendChild(rm);
  }
  return fig;
}

function photoGallery(photos) {
  const gallery = SantaApp.el("div", null, { class: "receipt-gallery" });
  for (const photo of photos || []) gallery.appendChild(buildPhotoFigure(photo));
  return gallery;
}

function appendPhotoGalleryWithRemove(container, receipt, eventId, errNode, refresh) {
  if (!receipt.photos || receipt.photos.length === 0) return;
  const gallery = SantaApp.el("div", null, { class: "receipt-gallery" });
  for (const photo of receipt.photos) {
    const fig = buildPhotoFigure(photo, async (rm) => {
      rm.disabled = true;
      const res = await SantaApp.api(
        `/api/v1/events/${encodeURIComponent(eventId)}/receipt/photos/${encodeURIComponent(photo.id)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        SantaApp.setAlert(errNode, apiErrorMessage(res));
        rm.disabled = false;
        return;
      }
      await refresh();
    });
    gallery.appendChild(fig);
  }
  container.appendChild(gallery);
}

export function renderOwnReceipt(container, refresh) {
  if (!container) return;
  SantaApp.clear(container);
  const ev = state.event;
  if (!ev || ev.status !== "drawn") {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  const eventId = state.eventId;
  const receipt = ownReceipt();
  const err = SantaApp.el("p", null, { role: "alert", class: "receipt-error", hidden: "" });

  container.appendChild(
    SantaApp.el("span", t("receipt.sectionLabel", null, "Gift receipt"), {
      class: "dir-section-label",
    }),
  );

  if (!receipt) {
    state.receiptEditingMessage = false;
    container.appendChild(
      SantaApp.el(
        "p",
        t(
          "receipt.notReceivedHint",
          null,
          "Once your gift arrives, let everyone know you received it.",
        ),
        { class: "hint" },
      ),
    );
    const btn = SantaApp.el("button", t("receipt.confirmButton", null, "J'ai reçu mon cadeau !"), {
      type: "button",
      id: "receipt-confirm-btn",
      class: "btn-receipt btn-receipt-confirm btn-block receipt-confirm-btn",
    });
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(eventId)}/receipt`, {
        method: "POST",
      });
      if (res.status !== 201) {
        SantaApp.setAlert(err, apiErrorMessage(res));
        btn.disabled = false;
        return;
      }
      state.receiptEditingMessage = false;
      await refresh();
    });
    container.appendChild(btn);
    container.appendChild(err);
    return;
  }

  // Appreciation message: display as read-only text once saved; Edit switches
  // to a textarea + Save. With no saved message yet, show the editor directly.
  const msgWrap = SantaApp.el("div", null, { class: "receipt-message-editor" });
  msgWrap.appendChild(
    SantaApp.el("span", t("receipt.messageLabel", null, "Appreciation message"), {
      class: "receipt-field-label",
    }),
  );
  const editingMessage = !receipt.message || state.receiptEditingMessage;
  if (!editingMessage) {
    const display = SantaApp.el("div", null, { class: "receipt-message-display" });
    display.appendChild(
      SantaApp.el("p", receipt.message, { class: "receipt-text receipt-message-display" }),
    );
    const editBtn = SantaApp.el("button", t("receipt.editMessage", null, "Edit"), {
      type: "button",
      class: "btn-secondary receipt-edit-message",
    });
    editBtn.addEventListener("click", () => {
      state.receiptEditingMessage = true;
      renderOwnReceipt(container, refresh);
    });
    display.appendChild(editBtn);
    msgWrap.appendChild(display);
  } else {
    const textarea = SantaApp.el("textarea", null, {
      id: "receipt-message",
      name: "message",
      rows: "3",
      maxlength: String(MAX_MESSAGE),
      placeholder: t("receipt.messagePlaceholder", null, "Leave a thank-you message (optional)"),
      "aria-label": t("receipt.messageLabel", null, "Appreciation message"),
    });
    textarea.value = receipt.message || "";
    msgWrap.appendChild(textarea);
    const counter = SantaApp.el("span", `${textarea.value.length}/${MAX_MESSAGE}`, {
      class: "hint receipt-counter",
    });
    textarea.addEventListener("input", () => {
      counter.textContent = `${textarea.value.length}/${MAX_MESSAGE}`;
    });
    const saveLabel = t("receipt.saveMessage", null, "Save message");
    const saveMsg = SantaApp.el("button", "✓", {
      type: "button",
      class: "receipt-save-message",
      "aria-label": saveLabel,
      title: saveLabel,
    });
    saveMsg.addEventListener("click", async () => {
      saveMsg.disabled = true;
      const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(eventId)}/receipt`, {
        method: "PATCH",
        body: JSON.stringify({ message: textarea.value }),
      });
      if (!res.ok) {
        SantaApp.setAlert(err, apiErrorMessage(res));
        saveMsg.disabled = false;
        return;
      }
      state.receiptEditingMessage = false;
      await refresh();
    });
    const actions = SantaApp.el("div", null, { class: "receipt-message-actions" });
    actions.appendChild(counter);
    actions.appendChild(saveMsg);
    msgWrap.appendChild(actions);
  }
  container.appendChild(msgWrap);

  // Photos (optional, add/remove later)
  const photoWrap = SantaApp.el("div", null, { class: "receipt-photos-editor" });
  photoWrap.appendChild(
    SantaApp.el("span", t("receipt.photosLabel", null, "Photos"), {
      class: "receipt-field-label",
    }),
  );
  const photos = receipt.photos || [];
  if (photos.length > 0) {
    appendPhotoGalleryWithRemove(photoWrap, receipt, eventId, err, refresh);
  }
  const countHint = SantaApp.el(
    "span",
    t(
      "receipt.photosCount",
      { n: photos.length, max: MAX_PHOTOS },
      `${photos.length}/${MAX_PHOTOS}`,
    ),
    { class: "hint receipt-photo-count" },
  );
  photoWrap.appendChild(countHint);
  if (photos.length < MAX_PHOTOS) {
    const fileInput = SantaApp.el("input", null, {
      type: "file",
      id: "receipt-photo-input",
      accept: "image/jpeg,image/png,image/webp",
      class: "receipt-photo-input",
    });
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (file.size > MAX_PHOTO_BYTES) {
        SantaApp.setAlert(err, t("receipt.photoTooLarge", null, "Photo must be at most 5 MB."));
        fileInput.value = "";
        return;
      }
      const res = await uploadPhotoFile(eventId, file);
      if (res.status !== 201) {
        SantaApp.setAlert(err, apiErrorMessage(res));
        fileInput.value = "";
        return;
      }
      await refresh();
    });
    photoWrap.appendChild(fileInput);
  }
  container.appendChild(photoWrap);

  // Revert confirmation (deletes message + photos)
  const revertBtn = SantaApp.el("button", t("receipt.revertButton", null, "Cancel"), {
    type: "button",
    class: "btn-receipt btn-receipt-revert btn-block receipt-revert-btn",
  });
  revertBtn.addEventListener("click", async () => {
    const warning = t(
      "receipt.revertWarning",
      null,
      "Revert receipt? Your appreciation message and all photos will be deleted.",
    );
    if (typeof window !== "undefined" && window.confirm && !window.confirm(warning)) return;
    revertBtn.disabled = true;
    const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(eventId)}/receipt`, {
      method: "DELETE",
    });
    if (!res.ok) {
      SantaApp.setAlert(err, apiErrorMessage(res));
      revertBtn.disabled = false;
      return;
    }
    state.receiptEditingMessage = false;
    await refresh();
  });
  container.appendChild(revertBtn);
  container.appendChild(err);
}

/** Read-only receipt block rendered on other participants' directory cards. */
export function renderMemberReceipt(li, receipt) {
  if (!receipt) return;
  const block = SantaApp.el("div", null, { class: "dir-block receipt-block" });
  block.appendChild(
    SantaApp.el("span", t("receipt.sectionLabel", null, "Gift receipt"), {
      class: "dir-section-label",
    }),
  );
  if (receipt.message) {
    block.appendChild(SantaApp.el("p", receipt.message, { class: "receipt-text" }));
  }
  if (receipt.photos && receipt.photos.length > 0) {
    block.appendChild(photoGallery(receipt.photos));
  }
  li.appendChild(block);
}
