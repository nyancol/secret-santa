/* Participant directory: shipping profiles + wishlists (no assignments).
 * The viewer's own sub-card is a static skeleton in event.html that hosts the
 * live address + wishlist edit forms (the former "My shipping profile" and
 * "My wishlist" cards). renderDirectory moves it into participant order;
 * moving the node — instead of rebuilding it — keeps the listeners wired once
 * in main.js, so no re-binding is needed. */
import { state } from "./state.js";
import {
  wishlistUrlLink,
  dirInitials,
  overlayAvatarImage,
  DIR_AVATAR_VARIANTS,
  DIR_WISH_PREVIEW,
  t,
} from "./shared.js";
import { renderOwnReceipt, renderMemberReceipt } from "./receipt.js";

/* Cached own-card node (survives SantaApp.clear, which only detaches it).
 * Re-resolved whenever it is no longer connected, so a rebuilt DOM never
 * leaves the cache pointing at a stale detached node. */
let ownCard = null;

function resolveOwnCard() {
  if (!ownCard || !ownCard.isConnected) ownCard = document.getElementById("dir-own-card");
  return ownCard;
}

/** Fill the own sub-card header: avatar (PocketID picture over initials), name, badges. */
function renderOwnHead(selfIdx) {
  const me = selfIdx >= 0 ? state.directory[selfIdx] : null;
  const name = (me ? me.displayName || me.userId : state.me?.displayName || state.me?.id) || "?";
  const avatar = ownCard.querySelector("#dir-own-avatar");
  const variant = DIR_AVATAR_VARIANTS[(selfIdx < 0 ? 0 : selfIdx) % DIR_AVATAR_VARIANTS.length];
  avatar.className = `avatar avatar-lg ${variant}`;
  SantaApp.clear(avatar);
  avatar.appendChild(document.createTextNode(dirInitials(name)));
  avatar.setAttribute("aria-label", name);
  if (me?.avatarUrl) overlayAvatarImage(avatar, me.avatarUrl);
  const nameEl = ownCard.querySelector("#dir-own-name");
  SantaApp.clear(nameEl);
  nameEl.appendChild(document.createTextNode(name));
  ownCard.querySelector("#dir-own-organiser").hidden = !(
    state.event && state.event.organiserId === state.me?.id
  );
  const badge = ownCard.querySelector("#dir-own-receipt-badge");
  if (badge) {
    badge.hidden = !me?.receipt;
    badge.textContent = t("receipt.receivedBadge", null, "J'ai reçu mon cadeau !");
  }
}

function insertOwnCard(list, selfIdx, refresh) {
  ownCard.hidden = false;
  renderOwnHead(selfIdx);
  renderOwnReceipt(ownCard.querySelector("#dir-own-receipt"), refresh);
  list.appendChild(ownCard);
}

export function renderDirectory(refresh = () => {}) {
  const list = document.getElementById("directory-list");
  const own = resolveOwnCard();
  SantaApp.clear(list); // detaches the own-card skeleton; re-inserted below
  // Privacy: directory payload carries names, profiles, wishlists only — never assignments.
  if (state.directory.length === 0) {
    list.appendChild(SantaApp.el("li", t("directory.none", null, "No participants yet.")));
  }
  const selfIdx = state.me ? state.directory.findIndex((d) => d.userId === state.me.id) : -1;
  state.directory.forEach((m, idx) => {
    if (own && idx === selfIdx) {
      insertOwnCard(list, selfIdx, refresh);
      return;
    }
    const name = m.displayName || m.userId;
    const li = SantaApp.el("li", null, { class: "dir-card" });

    const head = SantaApp.el("div", null, { class: "dir-head" });
    const idWrap = SantaApp.el("div", null, { class: "dir-id" });
    const avatar = SantaApp.el("div", dirInitials(name), {
      class: `avatar avatar-lg ${DIR_AVATAR_VARIANTS[idx % DIR_AVATAR_VARIANTS.length]}`,
      role: "img",
      "aria-label": name,
    });
    // PocketID profile picture when the member has one; the initials behind
    // it stay as the fallback (image removed on load error).
    if (m.avatarUrl) overlayAvatarImage(avatar, m.avatarUrl);
    idWrap.appendChild(avatar);
    const nameWrap = SantaApp.el("div", null, {});
    nameWrap.appendChild(SantaApp.el("h3", name, { class: "dir-name" }));
    const p = m.profile || {};
    idWrap.appendChild(nameWrap);
    head.appendChild(idWrap);
    if (state.event && state.event.organiserId === m.userId) {
      head.appendChild(
        SantaApp.el("span", t("directory.organiser", null, "organiser"), {
          class: "badge-organiser-outline",
        }),
      );
    }
    if (m.receipt) {
      head.appendChild(
        SantaApp.el("span", t("receipt.receivedBadge", null, "J'ai reçu mon cadeau !"), {
          class: "badge receipt-badge",
        }),
      );
    }
    li.appendChild(head);
    renderMemberReceipt(li, m.receipt);

    // Shipping profile section (always shown; empty state when blank).
    const ship = SantaApp.el("div", null, { class: "dir-block" });
    ship.appendChild(
      SantaApp.el("span", t("directory.shipping", null, "Shipping profile"), {
        class: "dir-section-label",
      }),
    );
    const addrParts = [
      p.addressLine1,
      [p.postalCode, p.city].filter(Boolean).join(" "),
      p.country,
    ].filter(Boolean);
    if (addrParts.length === 0) {
      ship.appendChild(
        SantaApp.el("p", t("directory.noShip", null, "No shipping info yet."), {
          class: "dir-empty",
        }),
      );
    } else {
      ship.appendChild(SantaApp.el("p", addrParts.join(", "), { class: "dir-addr" }));
      const contact = [p.phone, p.notes].filter(Boolean).join(" • ");
      if (contact) ship.appendChild(SantaApp.el("p", contact, { class: "dir-meta" }));
    }
    li.appendChild(ship);

    // Wishlist section (gold bullets; expandable past the preview limit).
    const wishBlock = SantaApp.el("div", null, { class: "dir-block" });
    wishBlock.appendChild(
      SantaApp.el("span", t("directory.wishlist", null, "Wishlist"), {
        class: "dir-section-label",
      }),
    );
    const wishes = m.wishlist || [];
    if (wishes.length === 0) {
      wishBlock.appendChild(
        SantaApp.el("p", t("directory.noWish", null, "No wishlist yet."), { class: "dir-empty" }),
      );
    } else {
      const ul = SantaApp.el("ul", null, { class: "dir-wishes" });
      const extras = [];
      wishes.forEach((w, i) => {
        const row = SantaApp.el("li", null, {});
        row.appendChild(SantaApp.el("span", "•", { class: "dir-bullet", "aria-hidden": "true" }));
        row.appendChild(SantaApp.el("span", w.label));
        const link = wishlistUrlLink(w.url, w.label);
        if (link) row.appendChild(link);
        if (i >= DIR_WISH_PREVIEW) {
          row.hidden = true;
          extras.push(row);
        }
        ul.appendChild(row);
      });
      wishBlock.appendChild(ul);
      if (extras.length > 0) {
        const toggle = SantaApp.el(
          "button",
          t("directory.more", { n: extras.length }, `+${extras.length} more`),
          {
            type: "button",
            class: "dir-toggle",
          },
        );
        toggle.addEventListener("click", () => {
          const collapsed = extras[0].hidden;
          for (const row of extras) row.hidden = !collapsed;
          SantaApp.clear(toggle);
          toggle.appendChild(
            document.createTextNode(
              collapsed
                ? t("directory.less", null, "Show less")
                : t("directory.more", { n: extras.length }, `+${extras.length} more`),
            ),
          );
        });
        wishBlock.appendChild(toggle);
      }
    }
    li.appendChild(wishBlock);

    list.appendChild(li);
  });
  // Defensive: a viewer missing from the directory payload still gets their
  // editable own card (it carries the only address/wishlist edit forms).
  if (own && !list.contains(own)) insertOwnCard(list, selfIdx, refresh);
}
