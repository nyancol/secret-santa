/* Event facts, edit form, and delete section. */
import { state, isOrganiser, isDraft } from "./state.js";
import { t } from "./shared.js";

export function renderFacts() {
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

export function renderEdit() {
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

export async function onEditSubmit(ev, refresh) {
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

export function renderDelete() {
  // Organiser-only, available in draft AND after the draw.
  const section = document.getElementById("delete-section");
  section.hidden = !isOrganiser();
  const card = document.getElementById("delete-card");
  if (card) card.hidden = !isOrganiser();
}

export async function onDelete() {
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
