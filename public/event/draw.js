/* Publish & draw section, anchor nav, and giftee reveal. */
import { state, isOrganiser, isDraft, rosterName } from "./state.js";
import { avatarFor, t } from "./shared.js";

export function renderDraw() {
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
      msg += " ";
      msg += t(
        "draw.emailNote",
        null,
        "Every participant will receive an email with a link to reveal their giftee.",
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
export function renderNav() {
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
export function applyPublishedPhoneOrder() {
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

export async function onDraw(refresh) {
  const err = document.getElementById("draw-error");
  const n = (state.event.roster || []).length;
  if (
    !window.confirm(
      t("draw.confirm", { n }, `Publish now? Each of the ${n} participants will receive an email.`),
    )
  )
    return;
  const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/publish`, {
    method: "POST",
  });
  if (res.ok) {
    SantaApp.setAlert(err, null);
    showPublishResult(res.data?.notifications);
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

/** Post-publish email summary banner (hero card; survives the re-render). */
export function showPublishResult(notifications) {
  const box = document.getElementById("publish-result");
  if (!box) return;
  const sent = notifications?.sent ?? 0;
  const skipped = notifications?.skipped ?? 0;
  const failed = notifications?.failed ?? 0;
  SantaApp.clear(box);
  box.hidden = false;
  box.className = failed > 0 ? "banner-warn" : "banner-success";
  box.appendChild(
    document.createTextNode(
      t(
        "draw.published",
        { sent, skipped, failed },
        `Published! ${sent} email(s) sent, ${skipped} skipped (no address), ${failed} failed.`,
      ),
    ),
  );
}

/** Human-readable explanation of a 422 draw_impossible payload. */
export function describeImpossibleDraw(data) {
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

export async function renderGiftee() {
  const text = document.getElementById("giftee-text");
  const note = document.getElementById("giftee-blind-note");
  SantaApp.clear(text);
  const res = await SantaApp.api(`/api/v1/events/${encodeURIComponent(state.eventId)}/my-giftee`);
  if (res.ok) {
    // Revealed state: festive centered card content.
    const gifteeName = res.data.giftee?.displayName || res.data.giftee?.id || "?";
    text.appendChild(avatarFor(gifteeName, res.data.giftee?.avatarUrl));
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
