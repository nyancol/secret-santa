/* Exclusion pairs (draft-only, organiser-only). */
import { state, rosterName } from "./state.js";
import { t } from "./shared.js";

export function renderExclusions() {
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

export async function onExclusionAdd(ev) {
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

export async function reloadExclusions() {
  const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/exclusions`);
  if (res.ok) state.exclusions = res.data?.exclusions || [];
  renderExclusions();
}

export async function onExclusionRemove(x) {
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
