/* Participant directory: shipping profiles + wishlists (no assignments). */
import { state } from "./state.js";
import {
  wishlistUrlLink,
  dirInitials,
  DIR_AVATAR_VARIANTS,
  DIR_WISH_PREVIEW,
  t,
} from "./shared.js";

export function renderDirectory() {
  const list = document.getElementById("directory-list");
  SantaApp.clear(list);
  // Privacy: directory payload carries names, profiles, wishlists only — never assignments.
  if (state.directory.length === 0) {
    list.appendChild(SantaApp.el("li", t("directory.none", null, "No participants yet.")));
    return;
  }
  state.directory.forEach((m, idx) => {
    const name = m.displayName || m.userId;
    const li = SantaApp.el("li", null, { class: "dir-card" });

    const head = SantaApp.el("div", null, { class: "dir-head" });
    const idWrap = SantaApp.el("div", null, { class: "dir-id" });
    const avatar = SantaApp.el("div", dirInitials(name), {
      class: `avatar avatar-lg ${DIR_AVATAR_VARIANTS[idx % DIR_AVATAR_VARIANTS.length]}`,
      role: "img",
      "aria-label": name,
    });
    idWrap.appendChild(avatar);
    const nameWrap = SantaApp.el("div", null, {});
    nameWrap.appendChild(SantaApp.el("h3", name, { class: "dir-name" }));
    const p = m.profile || {};
    const place = [p.city, p.country].filter(Boolean).join(", ");
    const sub = SantaApp.el(
      "p",
      place ? `${name} — ${place}` : t("directory.pending", null, "Location pending"),
      {
        class: place ? "dir-sub" : "dir-sub pending",
      },
    );
    nameWrap.appendChild(sub);
    idWrap.appendChild(nameWrap);
    head.appendChild(idWrap);
    if (state.event && state.event.organiserId === m.userId) {
      head.appendChild(
        SantaApp.el("span", t("directory.organiser", null, "organiser"), {
          class: "badge-organiser-outline",
        }),
      );
    }
    li.appendChild(head);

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
}
