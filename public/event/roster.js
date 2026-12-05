/* Roster list + invite search/add (draft-only, organiser-only). */
import { state, isOrganiser, isDraft } from "./state.js";
import { avatarFor, t } from "./shared.js";

export function renderRoster(refresh) {
  const list = document.getElementById("roster-list");
  SantaApp.clear(list);
  for (const m of state.event.roster || []) {
    const li = SantaApp.el("li", null, { class: "roster-item" });
    li.appendChild(avatarFor(m.displayName || m.id, m.avatarUrl));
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
      btn.addEventListener("click", () => onRosterRemove(m.id, refresh));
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
  if (isOrganiser() && isDraft()) void loadInviteList("", refresh);
}

export async function onRosterRemove(userId, refresh) {
  // Path-param form, no body (per spec).
  await SantaApp.api(
    `/api/v1/events/${encodeURIComponent(state.eventId)}/participants/${encodeURIComponent(userId)}`,
    { method: "DELETE" },
  );
  await refresh();
}

export async function onInviteSearch(ev, refresh) {
  ev.preventDefault();
  await loadInviteList(ev.target.elements.q.value.trim(), refresh);
}

/** List users available to invite (empty query = recent users); roster members are flagged. */
export async function loadInviteList(q, refresh) {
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
    li.appendChild(avatarFor(u.displayName || u.id, u.avatarUrl));
    li.appendChild(SantaApp.el("span", u.displayName || u.id));
    if (!onRoster.has(u.id)) {
      li.appendChild(document.createTextNode(" "));
      const btn = SantaApp.el("button", t("invite.add", null, "Add"), {
        type: "button",
        "data-user": u.id,
        class: "btn-primary btn-small",
      });
      btn.addEventListener("click", () => onInviteAdd(u.id, refresh));
      li.appendChild(btn);
    } else {
      li.appendChild(document.createTextNode(t("roster.already", null, " (already in roster)")));
    }
    box.appendChild(li);
  }
  if ((res.data || []).length === 0)
    box.appendChild(SantaApp.el("li", t("invite.noUsers", null, "No users found.")));
}

export async function onInviteAdd(userId, refresh) {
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
