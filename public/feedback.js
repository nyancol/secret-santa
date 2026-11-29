/* Footer feedback dialog: authenticated-only, Bug/Idea toggle, POST /api/v1/feedback. */
"use strict";

const SantaFeedback = (() => {
  const TITLE_MAX = 140;
  const FIELD_MAX = 1000;
  let type = "bug";
  let opened = false;

  function t(key, vars, fallback) {
    try {
      if (window.SantaI18n) return window.SantaI18n.t(key, vars);
    } catch {
      /* ignore */
    }
    return fallback ?? key;
  }

  function ensureDialog() {
    let dlg = document.getElementById("feedback-dialog");
    if (dlg) return dlg;
    dlg = document.createElement("div");
    dlg.id = "feedback-dialog";
    dlg.className = "feedback-overlay";
    dlg.hidden = true;
    dlg.innerHTML = [
      '<div class="feedback-card" role="dialog" aria-modal="true" aria-labelledby="feedback-title">',
      '<h2 id="feedback-title"></h2>',
      '<div class="feedback-toggle" role="group">',
      '<button type="button" id="feedback-tab-bug"></button>',
      '<button type="button" id="feedback-tab-idea"></button>',
      "</div>",
      '<label><span id="feedback-title-label"></span><input id="feedback-title-input" maxlength="140" /><small id="feedback-title-count"></small></label>',
      '<div id="feedback-bug-fields">',
      '<label><span id="feedback-observed-label"></span><textarea id="feedback-observed" rows="3" maxlength="1000"></textarea></label>',
      '<label><span id="feedback-expected-label"></span><textarea id="feedback-expected" rows="3" maxlength="1000"></textarea></label>',
      '<label><span id="feedback-repro-label"></span><textarea id="feedback-repro" rows="3" maxlength="1000"></textarea></label>',
      "</div>",
      '<div id="feedback-idea-fields" hidden>',
      '<label><span id="feedback-problem-label"></span><textarea id="feedback-problem" rows="3" maxlength="1000"></textarea></label>',
      '<label><span id="feedback-done-label"></span><textarea id="feedback-done" rows="3" maxlength="1000"></textarea></label>',
      "</div>",
      '<p id="feedback-status" role="status" hidden></p>',
      '<p id="feedback-error" role="alert" hidden></p>',
      '<div class="feedback-actions">',
      '<button type="button" id="feedback-cancel" class="feedback-cancel"></button>',
      '<button type="button" id="feedback-submit" class="feedback-submit"></button>',
      "</div>",
      "</div>",
    ].join("");
    document.body.appendChild(dlg);
    dlg.querySelector("#feedback-tab-bug").addEventListener("click", () => setType("bug"));
    dlg.querySelector("#feedback-tab-idea").addEventListener("click", () => setType("idea"));
    dlg.querySelector("#feedback-cancel").addEventListener("click", close);
    dlg.querySelector("#feedback-title-input").addEventListener("input", updateCounts);
    dlg.querySelector("#feedback-submit").addEventListener("click", submit);
    dlg.addEventListener("click", (ev) => {
      if (ev.target === dlg) close();
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && opened) close();
    });
    return dlg;
  }

  function applyTexts() {
    const q = (id) => document.getElementById(id);
    if (q("feedback-title"))
      q("feedback-title").textContent = t("feedback.title", null, "Give feedback");
    if (q("feedback-tab-bug"))
      q("feedback-tab-bug").textContent = t("feedback.typeBug", null, "Bug");
    if (q("feedback-tab-idea"))
      q("feedback-tab-idea").textContent = t("feedback.typeIdea", null, "Idea");
    if (q("feedback-title-label"))
      q("feedback-title-label").textContent = t("feedback.fieldTitle", null, "Title");
    const ti = q("feedback-title-input");
    if (ti) ti.placeholder = t("feedback.fieldTitlePh", null, "Short summary, max 140");
    if (q("feedback-observed-label"))
      q("feedback-observed-label").textContent = t("feedback.observed", null, "Observed behavior");
    if (q("feedback-expected-label"))
      q("feedback-expected-label").textContent = t("feedback.expected", null, "Expected behavior");
    if (q("feedback-repro-label"))
      q("feedback-repro-label").textContent = t("feedback.repro", null, "Reproduction steps");
    if (q("feedback-problem-label"))
      q("feedback-problem-label").textContent = t("feedback.problem", null, "Describe idea");
    if (q("feedback-done-label"))
      q("feedback-done-label").textContent = t("feedback.done", null, "Done looks like");
    if (q("feedback-cancel"))
      q("feedback-cancel").textContent = t("feedback.cancel", null, "Cancel");
    if (q("feedback-submit"))
      q("feedback-submit").textContent = t("feedback.submit", null, "Send feedback");
    updateCounts();
  }

  function setType(next) {
    type = next;
    const dlg = ensureDialog();
    dlg.querySelector("#feedback-bug-fields").hidden = type !== "bug";
    dlg.querySelector("#feedback-idea-fields").hidden = type !== "idea";
    dlg.querySelector("#feedback-tab-bug").classList.toggle("active", type === "bug");
    dlg.querySelector("#feedback-tab-idea").classList.toggle("active", type === "idea");
  }

  function updateCounts() {
    const title = document.getElementById("feedback-title-input");
    const count = document.getElementById("feedback-title-count");
    if (title && count)
      count.textContent = t(
        "feedback.chars",
        { n: title.value.length },
        `${title.value.length}/140`,
      );
  }

  function open() {
    const dlg = ensureDialog();
    applyTexts();
    setType(type);
    clearStatus();
    dlg.hidden = false;
    opened = true;
    const input = document.getElementById("feedback-title-input");
    if (input) input.focus();
  }

  function close() {
    const dlg = document.getElementById("feedback-dialog");
    if (dlg) dlg.hidden = true;
    opened = false;
  }

  function setError(msg) {
    const el = document.getElementById("feedback-error");
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
  }

  function setStatus(html) {
    const el = document.getElementById("feedback-status");
    if (!el) return;
    el.innerHTML = "";
    if (!html) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.textContent = html.text;
    if (html.url) {
      el.appendChild(document.createTextNode(" "));
      const a = document.createElement("a");
      a.href = html.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = html.label;
      el.appendChild(a);
    }
  }

  function clearStatus() {
    setError("");
    setStatus(null);
  }

  function errorFor(code, fallback) {
    if (code === "validation_error")
      return t("feedback.errorValidation", null, "Please check the highlighted fields.");
    if (code === "feedback_not_configured")
      return t("feedback.errorNotConfigured", null, "Feedback is not configured on this server.");
    if (code === "rate_limited")
      return t(
        "feedback.errorRateLimited",
        null,
        "Too many reports — please wait a minute and try again.",
      );
    return (
      fallback || t("feedback.errorGeneric", null, "Could not send feedback. Please try again.")
    );
  }

  async function submit() {
    const btn = document.getElementById("feedback-submit");
    if (!btn || btn.disabled) return;
    clearStatus();
    const title = document.getElementById("feedback-title-input").value.trim();
    const payload = { type, title };
    if (type === "bug") {
      payload.observed = document.getElementById("feedback-observed").value.trim();
      payload.expected = document.getElementById("feedback-expected").value.trim();
      payload.repro = document.getElementById("feedback-repro").value.trim();
    } else {
      payload.problem = document.getElementById("feedback-problem").value.trim();
      payload.done = document.getElementById("feedback-done").value.trim();
    }
    const fields =
      type === "bug"
        ? [payload.observed, payload.expected, payload.repro]
        : [payload.problem, payload.done];
    if (!title || title.length > TITLE_MAX || fields.some((f) => !f || f.length > FIELD_MAX)) {
      setError(errorFor("validation_error"));
      return;
    }
    btn.disabled = true;
    const orig = btn.textContent;
    btn.textContent = t("feedback.sending", null, "Sending…");
    try {
      const res = await window.SantaApp.api("/api/v1/feedback", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (res.ok && res.data && typeof res.data.number === "number") {
        setStatus({
          text: t("feedback.success", null, "Thanks! Issue created:"),
          url: res.data.url,
          label: `#${res.data.number}`,
        });
        return;
      }
      const code = res.data && res.data.error;
      setError(errorFor(code, window.SantaApp.errorMessage(code)));
    } catch {
      setError(errorFor(null));
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }

  function mountFooterLink(isAuthed) {
    let link = document.getElementById("feedback-link");
    if (!isAuthed) {
      if (link) link.remove();
      return;
    }
    if (link) return;
    const footer = document.querySelector(".site-footer");
    if (!footer) return;
    link = document.createElement("button");
    link.id = "feedback-link";
    link.type = "button";
    link.className = "feedback-link";
    link.textContent = t("feedback.link", null, "Give feedback");
    link.addEventListener("click", open);
    const switcher = footer.querySelector(".lang-switcher");
    if (switcher) footer.insertBefore(link, switcher);
    else footer.appendChild(link);
  }

  async function init() {
    try {
      const me = await window.SantaApp.api("/api/auth/me");
      mountFooterLink(me.ok);
    } catch {
      /* anonymous: no link */
    }
  }

  return { init, open, mountFooterLink };
})();

if (typeof window !== "undefined") {
  window.SantaFeedback = SantaFeedback;
  document.addEventListener("DOMContentLoaded", () => SantaFeedback.init());
}
