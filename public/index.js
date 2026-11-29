/* Event list + create form (index page). */
"use strict";

function t(key, vars, fallback) {
  try {
    if (typeof window !== "undefined" && window.SantaI18n) return window.SantaI18n.t(key, vars);
  } catch {
    /* ignore */
  }
  return fallback ?? key;
}

function tc(base, n) {
  try {
    if (typeof window !== "undefined" && window.SantaI18n) return window.SantaI18n.tc(base, n);
  } catch {
    /* ignore */
  }
  return `${n} event${n === 1 ? "" : "s"}`;
}

document.addEventListener("DOMContentLoaded", async () => {
  const me = await SantaApp.initHeader();
  document.body.classList.toggle("is-guest", !me);
  if (!me) {
    document.getElementById("login-prompt").hidden = false;
    return;
  }
  const section = document.getElementById("events-section");
  section.hidden = false;
  await loadEvents();

  document.getElementById("create-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.target;
    const err = document.getElementById("create-error");
    const payload = {
      name: form.elements.name.value.trim(),
      budgetAmount: Number(form.elements.budgetAmount.value),
      budgetCurrency: form.elements.budgetCurrency.value.trim(),
    };
    if (form.elements.description.value.trim())
      payload.description = form.elements.description.value.trim();
    const res = await SantaApp.api("/api/v1/events", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (res.status === 201) {
      window.location.href = `/event.html?id=${encodeURIComponent(res.data.id)}`;
      return;
    }
    // 422 validation_error: keep entered values, show inline error.
    SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
  });
});

async function loadEvents() {
  const err = document.getElementById("events-error");
  const list = document.getElementById("event-list");
  const empty = document.getElementById("empty-state");
  const count = document.getElementById("event-count");
  const res = await SantaApp.api("/api/v1/events");
  SantaApp.clear(list);
  if (res.status === 401) {
    SantaApp.setAlert(err, SantaApp.errorMessage("unauthorized"));
    return;
  }
  if (!res.ok) {
    SantaApp.setAlert(err, SantaApp.errorMessage(SantaApp.apiError(res)));
    return;
  }
  SantaApp.setAlert(err, null);
  const events = res.data || [];
  empty.hidden = events.length !== 0;
  if (count) count.textContent = tc("events.count", events.length);
  const stats = document.getElementById("site-stats");
  if (stats)
    stats.textContent =
      events.length === 0
        ? t("footer.baseline", null, "Secret Santa — private among friends")
        : `Secret Santa — ${tc("events.count", events.length)}`;
  for (const e of events) {
    const li = SantaApp.el("li", null, { class: "event-row" });
    const link = SantaApp.el("a", null, {
      href: `/event.html?id=${encodeURIComponent(e.id)}`,
    });
    const main = SantaApp.el("span", null, { class: "event-main" });
    main.appendChild(
      SantaApp.el("span", e.name || t("events.unnamed", null, "(unnamed)"), {
        class: "event-name",
      }),
    );
    const badges = SantaApp.el("span", null, { class: "event-badges" });
    const roleKey = e.role === "organiser" ? "organiser" : "member";
    const statusKey = e.status === "drawn" ? "drawn" : "draft";
    const role =
      e.role === "organiser"
        ? t("events.role.organiser", null, "organiser")
        : t("events.role.member", null, "member");
    const status =
      e.status === "drawn"
        ? t("events.status.drawn", null, "drawn")
        : t("events.status.draft", null, "draft");
    badges.appendChild(SantaApp.el("span", role, { class: `badge badge-${roleKey}` }));
    badges.appendChild(SantaApp.el("span", status, { class: `badge badge-${statusKey}` }));
    main.appendChild(badges);
    link.appendChild(main);
    link.appendChild(SantaApp.el("span", "›", { class: "event-chevron", "aria-hidden": "true" }));
    li.appendChild(link);
    list.appendChild(li);
  }
}
