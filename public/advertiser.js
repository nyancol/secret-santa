/* Marketing studio (sponsored-prank-ads v1): knight/Brique gates, take-brick,
 * library, slot assignment, stats day-table, close. Same-origin only,
 * textContent-only DOM (never innerHTML), no inline handlers. */
"use strict";

(async function () {
  const $ = (id) => document.getElementById(id);
  const api = (path, options) => window.SantaApp.api(path, options);
  const t = (key, vars, fallback) => {
    try {
      const hit = window.SantaI18n.t(key, vars);
      if (hit && hit !== key) return hit;
    } catch {
      /* ignore */
    }
    return fallback;
  };

  const STATES = ["state-knights-lock", "state-take-brick", "state-create", "state-studio"];

  function showOnly(id) {
    for (const s of STATES) $(s).hidden = s !== id;
  }

  function fail(err) {
    const box = $("ads-error");
    box.hidden = false;
    box.textContent = err;
  }

  function clearFail() {
    $("ads-error").hidden = true;
    $("ads-error").textContent = "";
  }

  let marketer = null;
  let campaign = null;
  let activeSlot = null;
  let library = [];

  async function boot() {
    const me = await window.SantaApp.initHeader();
    if (!me) {
      $("login-prompt").hidden = false;
      return;
    }
    $("login-prompt").hidden = true;
    $("ads-app").hidden = false;
    await refresh();
  }

  async function refresh() {
    clearFail();
    const res = await api("/api/v1/marketer/me");
    if (!res.ok) {
      fail(window.SantaApp.errorMessage(window.SantaApp.apiError(res)));
      return;
    }
    marketer = res.data;
    if (!marketer.isKnight) {
      showOnly("state-knights-lock");
      return;
    }
    const act = await api("/api/v1/campaigns/active");
    campaign = act.ok && act.data ? act.data.campaign : null;
    activeSlot = act.ok && act.data ? act.data.slot : null;
    if (!marketer.isMarketer) {
      renderTakeBrick();
      showOnly("state-take-brick");
      return;
    }
    if (!campaign) {
      showOnly("state-create");
      return;
    }
    await renderStudio();
    showOnly("state-studio");
  }

  function renderTakeBrick() {
    const check = $("shame-check");
    const confirm = $("take-confirm-btn");
    check.checked = false;
    confirm.disabled = true;
  }

  async function renderStudio() {
    $("studio-campaign-name").textContent = campaign.name || "";
    const who = await api("/api/auth/me");
    $("studio-marketer").textContent = who.ok && who.data ? who.data.displayName || "" : "";
    await loadLibrary();
    await loadStats();
    await loadPick();
  }

  let pick = null;

  async function loadPick() {
    const noCamp = $("pick-no-campaign");
    const wrap = $("pick-current-wrap");
    const empty = $("pick-empty");
    const err = $("pick-error");
    const saved = $("pick-saved");
    if (err) err.hidden = true;
    if (saved) saved.hidden = true;
    if ($("pick-remove-confirm")) $("pick-remove-confirm").hidden = true;
    if (!campaign) {
      if (noCamp) noCamp.hidden = false;
      if (wrap) wrap.hidden = true;
      if (empty) empty.hidden = true;
      return;
    }
    if (noCamp) noCamp.hidden = true;
    const res = await api("/api/v1/sponsored-items");
    pick =
      res.ok && res.data && Array.isArray(res.data.items) && res.data.items.length > 0
        ? res.data.items[0]
        : null;
    const form = $("pick-form");
    if (pick) {
      if (wrap) wrap.hidden = false;
      if (empty) empty.hidden = true;
      $("pick-current-label").textContent = pick.label || "";
      $("pick-current-url").textContent = pick.url || t("ads.noUrl", null, "No URL");
      $("pick-current-campaign").textContent = campaign.name || "";
      if (form) {
        form.elements.namedItem("label").value = pick.label || "";
        form.elements.namedItem("url").value = pick.url || "";
      }
    } else {
      if (wrap) wrap.hidden = true;
      if (empty) empty.hidden = false;
      if (form) {
        form.elements.namedItem("label").value = "";
        form.elements.namedItem("url").value = "";
      }
    }
  }

  async function loadLibrary() {
    const res = await api("/api/v1/library");
    library = res.ok && res.data ? res.data.items || [] : [];
    const list = $("library-list");
    window.SantaApp.clear(list);
    $("library-count").textContent = t(
      "ads.assetsCount",
      { n: library.length },
      `${library.length} assets`,
    );
    const select = $("slot-select");
    window.SantaApp.clear(select);
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = t("ads.unassigned", null, "— Unassigned —");
    select.appendChild(empty);
    for (const item of library) {
      const li = document.createElement("li");
      li.className = "lib-item";
      const idWrap = document.createElement("div");
      idWrap.className = "lib-id";
      const thumb = document.createElement("img");
      thumb.className = "lib-thumb";
      thumb.setAttribute("src", item.mediaUrl);
      thumb.setAttribute("alt", "");
      thumb.setAttribute("loading", "lazy");
      idWrap.appendChild(thumb);
      const meta = document.createElement("div");
      meta.style.minWidth = "0";
      const nm = document.createElement("div");
      nm.className = "lib-name";
      nm.textContent = item.mediaAlt;
      const sub = document.createElement("div");
      sub.className = "lib-sub";
      const sizeLabel = (item.format || "").replace("banner-", "").replace("-", "×");
      sub.textContent = `${sizeLabel} • ${item.linkUrl || t("ads.noUrl", null, "No URL")}`;
      meta.appendChild(nm);
      meta.appendChild(sub);
      idWrap.appendChild(meta);
      li.appendChild(idWrap);
      const right = document.createElement("div");
      right.style.display = "flex";
      right.style.alignItems = "center";
      right.style.gap = "0.25rem";
      const del = document.createElement("button");
      del.type = "button";
      del.className = "lib-delete";
      del.textContent = t("ads.delete", null, "Delete");
      del.setAttribute("aria-label", t("ads.deleteItem", { alt: item.mediaAlt }, "Delete item"));
      del.addEventListener("click", () => onDelete(item));
      right.appendChild(del);
      li.appendChild(right);
      list.appendChild(li);

      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = `${item.mediaAlt} (${(item.format || "").replace("banner-", "").replace("-", "×")})`;
      select.appendChild(opt);
    }
    const current = activeSlot ? activeSlot.library_id : "";
    select.value = current || "";
    renderPreview();
  }

  function renderPreview() {
    const box = $("slot-preview");
    window.SantaApp.clear(box);
    const id = $("slot-select").value;
    const item = library.find((i) => i.id === id);
    if (!item) {
      box.className = "slot-preview empty";
      box.textContent = t("ads.slotEmpty", null, "No creative assigned to this placement.");
      return;
    }
    box.className = "slot-preview";
    const thumb = document.createElement("img");
    thumb.setAttribute("src", item.mediaUrl);
    thumb.setAttribute("alt", "");
    box.appendChild(thumb);
    const active = document.createElement("span");
    active.textContent = t("ads.slotActive", { alt: item.mediaAlt }, `Active: ${item.mediaAlt}`);
    box.appendChild(active);
    const url = document.createElement("span");
    url.textContent = item.linkUrl || t("ads.noUrl", null, "No URL");
    box.appendChild(url);
  }

  async function loadStats() {
    const res = await api(`/api/v1/campaigns/${encodeURIComponent(campaign.id)}/stats?days=30`);
    if (!res.ok) return;
    const d = res.data;
    $("stats-views").textContent = String(d.totals.impressions);
    $("stats-clicks").textContent = String(d.totals.clicks);
    $("stats-ctr").textContent = `${Math.round((d.ctr || 0) * 100)}%`;
    const spark = $("stats-spark");
    window.SantaApp.clear(spark);
    const max = Math.max(1, ...d.byDay.map((r) => r.views));
    for (const row of d.byDay.slice(-14)) {
      const bar = document.createElement("span");
      bar.style.height = `${Math.max(4, Math.round((row.views / max) * 100))}%`;
      bar.title = `${row.day}: ${row.views}`;
      spark.appendChild(bar);
    }
    const body = $("stats-body");
    window.SantaApp.clear(body);
    for (const row of d.byDay) {
      const tr = document.createElement("tr");
      const tdDay = document.createElement("td");
      tdDay.textContent = row.day;
      const tdV = document.createElement("td");
      tdV.textContent = String(row.views);
      const tdC = document.createElement("td");
      tdC.textContent = String(row.clicks);
      tr.appendChild(tdDay);
      tr.appendChild(tdV);
      tr.appendChild(tdC);
      body.appendChild(tr);
    }
    const sponsored = d.sponsored || { totals: { adds: 0 }, byDay: [] };
    $("pick-stats-adds").textContent = String(sponsored.totals.adds ?? 0);
    const pickBody = $("pick-stats-body");
    window.SantaApp.clear(pickBody);
    for (const row of sponsored.byDay || []) {
      const tr = document.createElement("tr");
      const tdDay = document.createElement("td");
      tdDay.textContent = row.day;
      const tdA = document.createElement("td");
      tdA.textContent = String(row.adds);
      tr.appendChild(tdDay);
      tr.appendChild(tdA);
      pickBody.appendChild(tr);
    }
  }

  async function onDelete(item) {
    const res = await api(`/api/v1/library/${encodeURIComponent(item.id)}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      fail(window.SantaApp.errorMessage(window.SantaApp.apiError(res)));
      return;
    }
    await loadLibrary();
  }

  function wire() {
    $("shame-check").addEventListener("change", (ev) => {
      $("take-confirm-btn").disabled = !ev.target.checked;
    });
    $("take-confirm-btn").addEventListener("click", async () => {
      clearFail();
      const res = await api("/api/v1/marketer/request", {
        method: "POST",
        body: JSON.stringify({ brickAttest: "I take the blue brick of shame" }),
      });
      if (!res.ok) {
        fail(window.SantaApp.errorMessage(window.SantaApp.apiError(res)));
        return;
      }
      await refresh();
    });
    $("create-form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      clearFail();
      const input = ev.target.elements.namedItem("name");
      const res = await api("/api/v1/campaigns", {
        method: "POST",
        body: JSON.stringify({ name: input.value.trim() }),
      });
      if (!res.ok) {
        fail(window.SantaApp.errorMessage(window.SantaApp.apiError(res)));
        return;
      }
      await refresh();
    });
    const uploadFileInput = document.querySelector('#upload-form input[name="file"]');
    if (uploadFileInput) {
      uploadFileInput.addEventListener("change", async () => {
        const hint = $("upload-dims");
        hint.hidden = true;
        hint.textContent = "";
        const file = uploadFileInput.files && uploadFileInput.files[0];
        if (!file || typeof createImageBitmap !== "function") return;
        try {
          const bmp = await createImageBitmap(file);
          const w = bmp.width;
          const h = bmp.height;
          if (typeof bmp.close === "function") bmp.close();
          hint.hidden = false;
          if (w === 1200 && h === 120) {
            hint.textContent = t("ads.dimsFit", null, "Perfect fit: 1200 × 120.");
          } else {
            hint.textContent = t(
              "ads.dimsStretch",
              { w, h },
              `Your image is ${w} × ${h} — it will be stretched to 1200 × 120.`,
            );
          }
        } catch {
          /* unreadable file: server validation will reject it */
        }
      });
    }
    function uploadLimits() {
      const fallback = {
        maxUploadMb: 2,
        allowedMimes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
      };
      return (marketer && marketer.limits) || fallback;
    }

    function uploadErrorMessage(res) {
      const data = res.data || {};
      const details = data.details;
      const reason = typeof details === "string" ? details : details && details.reason;
      const maxMb =
        (details && details.maxMb) ||
        (marketer && marketer.limits && marketer.limits.maxUploadMb) ||
        2;
      switch (reason) {
        case "missing_file":
          return t("ads.uploadNoFile", null, "Choose an image file first.");
        case "bad_alt":
          return t("ads.uploadBadAlt", null, "Alt text is required (max 125 characters).");
        case "unsupported_type":
          return t(
            "ads.uploadBadType",
            null,
            "Unsupported image type. Use JPEG, PNG, WebP or GIF.",
          );
        case "file_too_large":
          return t("ads.uploadTooBig", { mb: maxMb }, `File too big — max ${maxMb} MB.`);
        case "bad_url":
          return t("ads.uploadBadUrl", null, "Destination URL must start with https://");
        case "multipart_failed":
          return t("ads.uploadInterrupted", null, "Upload was interrupted. Please try again.");
        default:
          return window.SantaApp.errorMessage(window.SantaApp.apiError(res));
      }
    }

    $("upload-form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      clearFail();
      const form = ev.target;
      const fileInput = form.elements.namedItem("file");
      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        fail(t("ads.uploadNoFile", null, "Choose an image file first."));
        return;
      }
      const limits = uploadLimits();
      if (limits.allowedMimes.indexOf(file.type) === -1) {
        fail(t("ads.uploadBadType", null, "Unsupported image type. Use JPEG, PNG, WebP or GIF."));
        return;
      }
      if (file.size > limits.maxUploadMb * 1024 * 1024) {
        fail(
          t(
            "ads.uploadTooBig",
            { mb: limits.maxUploadMb },
            `File too big — max ${limits.maxUploadMb} MB.`,
          ),
        );
        return;
      }
      const fd = new FormData();
      fd.append("file", file);
      fd.append("format", "banner-1200x120");
      fd.append("alt", form.elements.namedItem("alt").value.trim());
      const link = form.elements.namedItem("linkUrl").value.trim();
      if (link) fd.append("linkUrl", link);
      let res;
      try {
        const raw = await fetch("/api/v1/library", {
          method: "POST",
          credentials: "include",
          body: fd,
        });
        const text = await raw.text();
        let data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = null;
        }
        res = { status: raw.status, ok: raw.ok, data };
      } catch {
        fail(t("ads.uploadFailed", null, "Upload failed. Please try again."));
        return;
      }
      if (!res.ok) {
        fail(uploadErrorMessage(res));
        return;
      }
      form.reset();
      await loadLibrary();
    });
    $("slot-select").addEventListener("change", renderPreview);
    $("slot-save-btn").addEventListener("click", async () => {
      clearFail();
      $("slot-saved").hidden = true;
      const id = $("slot-select").value;
      if (!id) {
        fail(t("ads.pickOne", null, "Pick a library item first."));
        return;
      }
      const res = await api(
        `/api/v1/campaigns/${encodeURIComponent(campaign.id)}/slots/top-header`,
        { method: "PUT", body: JSON.stringify({ libraryItemId: id }) },
      );
      if (!res.ok) {
        fail(window.SantaApp.errorMessage(window.SantaApp.apiError(res)));
        return;
      }
      $("slot-saved").hidden = false;
      await refresh();
    });
    $("close-campaign-btn").addEventListener("click", async () => {
      clearFail();
      if (
        !window.confirm(
          t(
            "ads.closeConfirm",
            null,
            "Close this campaign? The live banner will be removed immediately.",
          ),
        )
      )
        return;
      const res = await api(`/api/v1/campaigns/${encodeURIComponent(campaign.id)}/close`, {
        method: "POST",
      });
      if (!res.ok) {
        fail(window.SantaApp.errorMessage(window.SantaApp.apiError(res)));
        return;
      }
      await refresh();
    });
    $("pick-form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      clearFail();
      const err = $("pick-error");
      const saved = $("pick-saved");
      err.hidden = true;
      saved.hidden = true;
      const form = ev.target;
      const label = form.elements.namedItem("label").value.trim();
      const url = form.elements.namedItem("url").value.trim();
      if (label.length < 1 || label.length > 300) {
        err.textContent = t(
          "ads.pickNeedLabel",
          null,
          "Please enter a gift label between 1 and 300 characters.",
        );
        err.hidden = false;
        return;
      }
      if (url && !/^https:\/\//.test(url)) {
        err.textContent = t("ads.pickBadUrl", null, "Destination URL must start with https://");
        err.hidden = false;
        return;
      }
      const res = await api("/api/v1/sponsored-items", {
        method: "POST",
        body: JSON.stringify({ label, url: url || null }),
      });
      if (!res.ok) {
        if (res.status === 409) {
          err.textContent = t(
            "ads.pickBadState",
            null,
            "Start an active campaign before setting a sponsored pick.",
          );
        } else {
          err.textContent = window.SantaApp.errorMessage(window.SantaApp.apiError(res));
        }
        err.hidden = false;
        return;
      }
      saved.hidden = false;
      await loadPick();
    });
    $("pick-remove-btn").addEventListener("click", () => {
      $("pick-remove-confirm").hidden = false;
    });
    $("pick-cancel-remove-btn").addEventListener("click", () => {
      $("pick-remove-confirm").hidden = true;
    });
    $("pick-confirm-remove-btn").addEventListener("click", async () => {
      clearFail();
      if (!pick) return;
      const res = await api(`/api/v1/sponsored-items/${encodeURIComponent(pick.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        fail(window.SantaApp.errorMessage(window.SantaApp.apiError(res)));
        return;
      }
      await loadPick();
    });
  }

  wire();
  void boot();
})();
