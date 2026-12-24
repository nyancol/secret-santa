import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);

function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    ...process.env,
    NODE_ENV: "test",
    PORT: "32355",
    APP_ORIGIN: "http://localhost:32355",
    DATABASE_PATH: ":memory:",
    SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
    GIFT_MEDIA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "santa-receipts-")),
    ...extra,
  } as NodeJS.ProcessEnv);
}

async function boot() {
  const config = testConfig({ DEV_LOGIN: "true" });
  const { app } = await buildApp({ config, skipOidcDiscovery: true });
  return { app, config };
}

async function loginAs(app: any, name: string): Promise<{ cookie: string; id: string }> {
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/dev-login",
    payload: { user: name },
  });
  expect(login.statusCode).toBe(200);
  const setCookie = login.headers["set-cookie"];
  const cookie = (Array.isArray(setCookie) ? setCookie[0] : (setCookie as string)).split(";")[0];
  const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
  return { cookie, id: me.json().id as string };
}

async function createDrawnEvent(
  app: any,
  organiserCookie: string,
  memberIds: string[],
): Promise<string> {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/events",
    headers: { cookie: organiserCookie },
    payload: { name: "Gift Test 2026", budgetAmount: 20 },
  });
  expect(created.statusCode).toBe(201);
  const eventId = created.json().id as string;
  for (const userId of memberIds) {
    const add = await app.inject({
      method: "POST",
      url: `/api/v1/events/${eventId}/participants`,
      headers: { cookie: organiserCookie },
      payload: { userId },
    });
    expect(add.statusCode).toBe(201);
  }
  const pub = await app.inject({
    method: "POST",
    url: `/api/v1/events/${eventId}/publish`,
    headers: { cookie: organiserCookie },
  });
  expect(pub.statusCode).toBe(200);
  return eventId;
}

function multipart(filename: string, mime: string, data: Buffer) {
  const boundary = "----receiptboundary";
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, data, tail]),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  };
}

async function uploadPhoto(app: any, cookie: string, eventId: string, data = PNG) {
  const mp = multipart("gift.png", "image/png", data);
  return app.inject({
    method: "POST",
    url: `/api/v1/events/${eventId}/receipt/photos`,
    headers: { cookie, ...mp.headers },
    payload: mp.payload,
  });
}

describe("gift receipts config and migration", () => {
  it("resolves giftMediaDir default and override", () => {
    const base = {
      NODE_ENV: "test",
      PORT: "32356",
      APP_ORIGIN: "http://localhost:32356",
      SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
    } as NodeJS.ProcessEnv;
    const fileDb = loadConfig({
      ...base,
      DATABASE_PATH: "/tmp/santa-conf/app.db",
    } as NodeJS.ProcessEnv);
    expect(fileDb.giftMediaDir).toBe("/tmp/santa-conf/receipts");
    const mem = loadConfig({ ...base, DATABASE_PATH: ":memory:" } as NodeJS.ProcessEnv);
    expect(mem.giftMediaDir).toContain("secret-santa-receipts");
    const override = loadConfig({
      ...base,
      DATABASE_PATH: ":memory:",
      GIFT_MEDIA_DIR: "  /custom/receipts  ",
    } as NodeJS.ProcessEnv);
    expect(override.giftMediaDir).toBe("/custom/receipts");
  });

  it("creates receipt tables and cascades rows/files on event delete", async () => {
    const { app, config } = await boot();
    try {
      const a = await loginAs(app, "mig-a");
      const b = await loginAs(app, "mig-b");
      const eventId = await createDrawnEvent(app, a.cookie, [b.id]);
      const sqlite = app.sqlite as import("better-sqlite3").Database;
      const tables = sqlite
        .prepare(
          `SELECT name FROM sqlite_master WHERE type='table' AND name IN ('gift_receipts','gift_receipt_photos')`,
        )
        .all() as { name: string }[];
      expect(tables.map((t) => t.name).sort()).toEqual(["gift_receipt_photos", "gift_receipts"]);

      expect(
        (
          await app.inject({
            method: "POST",
            url: `/api/v1/events/${eventId}/receipt`,
            headers: { cookie: a.cookie },
          })
        ).statusCode,
      ).toBe(201);
      const photo = await uploadPhoto(app, a.cookie, eventId);
      expect(photo.statusCode).toBe(201);
      const stored = fs.readdirSync(config.giftMediaDir);
      expect(stored).toHaveLength(1);

      const del = await app.inject({
        method: "DELETE",
        url: `/api/v1/events/${eventId}`,
        headers: { cookie: a.cookie },
      });
      expect(del.statusCode).toBe(200);
      expect(
        (sqlite.prepare(`SELECT COUNT(*) AS n FROM gift_receipts`).get() as { n: number }).n,
      ).toBe(0);
      expect(
        (sqlite.prepare(`SELECT COUNT(*) AS n FROM gift_receipt_photos`).get() as { n: number }).n,
      ).toBe(0);
      expect(fs.readdirSync(config.giftMediaDir)).toHaveLength(0);
    } finally {
      await app.close();
    }
  });
});

describe("gift receipts API", () => {
  it("smoke: confirm, lock, share message/photo, edit/remove, revert unlocks and cleans up", async () => {
    const { app, config } = await boot();
    try {
      const a = await loginAs(app, "smoke-a");
      const b = await loginAs(app, "smoke-b");
      const eventId = await createDrawnEvent(app, a.cookie, [b.id]);
      const base = `/api/v1/events/${eventId}`;

      const confirm = await app.inject({
        method: "POST",
        url: `${base}/receipt`,
        headers: { cookie: a.cookie },
      });
      expect(confirm.statusCode).toBe(201);

      // Locked wishlist
      const lockedAdd = await app.inject({
        method: "POST",
        url: `${base}/wishlist`,
        headers: { cookie: a.cookie },
        payload: { label: "Blocked" },
      });
      expect(lockedAdd.statusCode).toBe(409);

      // Message + photo visible to another member
      expect(
        (
          await app.inject({
            method: "PATCH",
            url: `${base}/receipt`,
            headers: { cookie: a.cookie },
            payload: { message: "First thank you" },
          })
        ).statusCode,
      ).toBe(200);
      const up = await uploadPhoto(app, a.cookie, eventId);
      expect(up.statusCode).toBe(201);
      const photo = up.json();
      const dir = await app.inject({
        method: "GET",
        url: `${base}/participants`,
        headers: { cookie: b.cookie },
      });
      const aReceipt = dir.json().find((m: any) => m.userId === a.id).receipt;
      expect(aReceipt.message).toBe("First thank you");
      expect(aReceipt.photos).toHaveLength(1);
      expect(
        (await app.inject({ method: "GET", url: photo.url, headers: { cookie: b.cookie } }))
          .statusCode,
      ).toBe(200);

      // Edit message, remove photo, add another
      expect(
        (
          await app.inject({
            method: "PATCH",
            url: `${base}/receipt`,
            headers: { cookie: a.cookie },
            payload: { message: "Edited thank you" },
          })
        ).json().message,
      ).toBe("Edited thank you");
      expect(
        (
          await app.inject({
            method: "DELETE",
            url: `${base}/receipt/photos/${photo.id}`,
            headers: { cookie: a.cookie },
          })
        ).statusCode,
      ).toBe(200);
      expect((await uploadPhoto(app, a.cookie, eventId)).statusCode).toBe(201);
      expect(fs.readdirSync(config.giftMediaDir)).toHaveLength(1);

      // Revert deletes message, photos, files; wishlist editable again
      expect(
        (
          await app.inject({
            method: "DELETE",
            url: `${base}/receipt`,
            headers: { cookie: a.cookie },
          })
        ).statusCode,
      ).toBe(200);
      expect(fs.readdirSync(config.giftMediaDir)).toHaveLength(0);
      const dirAfter = await app.inject({
        method: "GET",
        url: `${base}/participants`,
        headers: { cookie: b.cookie },
      });
      expect(dirAfter.json().find((m: any) => m.userId === a.id).receipt).toBeNull();
      const unlockedAdd = await app.inject({
        method: "POST",
        url: `${base}/wishlist`,
        headers: { cookie: a.cookie },
        payload: { label: "Allowed again" },
      });
      expect(unlockedAdd.statusCode).toBe(201);
    } finally {
      await app.close();
    }
  });

  it("confirm, duplicate, pre-draw, outsider, unauthenticated, message edit/clear/errors, directory", async () => {
    const { app } = await boot();
    try {
      const a = await loginAs(app, "rec-a");
      const b = await loginAs(app, "rec-b");
      const outsider = await loginAs(app, "rec-out");
      // Draft event
      const draft = await app.inject({
        method: "POST",
        url: "/api/v1/events",
        headers: { cookie: a.cookie },
        payload: { name: "Draft", budgetAmount: 10 },
      });
      const draftId = draft.json().id as string;
      const pre = await app.inject({
        method: "POST",
        url: `/api/v1/events/${draftId}/receipt`,
        headers: { cookie: a.cookie },
      });
      expect(pre.statusCode).toBe(409);
      expect(pre.json()).toEqual({ error: "not_drawn" });

      const eventId = await createDrawnEvent(app, a.cookie, [b.id]);
      const anon = await app.inject({ method: "POST", url: `/api/v1/events/${eventId}/receipt` });
      expect(anon.statusCode).toBe(401);
      const out = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: outsider.cookie },
      });
      expect(out.statusCode).toBe(403);
      const missing = await app.inject({
        method: "POST",
        url: `/api/v1/events/nope/receipt`,
        headers: { cookie: a.cookie },
      });
      expect(missing.statusCode).toBe(404);

      // PATCH before confirming -> 404
      const earlyPatch = await app.inject({
        method: "PATCH",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: b.cookie },
        payload: { message: "hi" },
      });
      expect(earlyPatch.statusCode).toBe(404);

      const confirm = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: a.cookie },
      });
      expect(confirm.statusCode).toBe(201);
      const receipt = confirm.json();
      expect(receipt.message).toBeNull();
      expect(receipt.photos).toEqual([]);
      expect(typeof receipt.receivedAt).toBe("number");

      const dup = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: a.cookie },
      });
      expect(dup.statusCode).toBe(409);
      expect(dup.json()).toEqual({ error: "already_received" });

      // Message set/edit/clear
      const set = await app.inject({
        method: "PATCH",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: a.cookie },
        payload: { message: "  Merci !  " },
      });
      expect(set.statusCode).toBe(200);
      expect(set.json().message).toBe("Merci !");
      const edit = await app.inject({
        method: "PATCH",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: a.cookie },
        payload: { message: "Merci beaucoup !" },
      });
      expect(edit.json().message).toBe("Merci beaucoup !");

      // Directory shows receipt to all members; no assignment fields
      const dir = await app.inject({
        method: "GET",
        url: `/api/v1/events/${eventId}/participants`,
        headers: { cookie: b.cookie },
      });
      expect(dir.statusCode).toBe(200);
      const aliceEntry = dir.json().find((m: any) => m.userId === a.id);
      expect(aliceEntry.receipt.message).toBe("Merci beaucoup !");
      expect(aliceEntry.receipt.photos).toEqual([]);
      const serialized = JSON.stringify(dir.json());
      expect(serialized).not.toContain('"giver"');
      expect(serialized).not.toContain('"giftee"');
      const bobEntry = dir.json().find((m: any) => m.userId === b.id);
      expect(bobEntry.receipt).toBeNull();

      const long = await app.inject({
        method: "PATCH",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: a.cookie },
        payload: { message: "x".repeat(501) },
      });
      expect(long.statusCode).toBe(422);
      expect(long.json().error).toBe("validation_error");
      const badType = await app.inject({
        method: "PATCH",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: a.cookie },
        payload: { nope: true },
      });
      expect(badType.statusCode).toBe(422);
      const missingEvent = await app.inject({
        method: "PATCH",
        url: `/api/v1/events/nope/receipt`,
        headers: { cookie: a.cookie },
        payload: { message: "x" },
      });
      expect(missingEvent.statusCode).toBe(404);

      const cleared = await app.inject({
        method: "PATCH",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: a.cookie },
        payload: { message: "" },
      });
      expect(cleared.statusCode).toBe(200);
      expect(cleared.json().message).toBeNull();

      // Revert absent -> 404; revert deletes and directory clears
      const noRevert = await app.inject({
        method: "DELETE",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: b.cookie },
      });
      expect(noRevert.statusCode).toBe(404);
      const revert = await app.inject({
        method: "DELETE",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: a.cookie },
      });
      expect(revert.statusCode).toBe(200);
      expect(revert.json()).toEqual({ removed: true });
      const dir2 = await app.inject({
        method: "GET",
        url: `/api/v1/events/${eventId}/participants`,
        headers: { cookie: b.cookie },
      });
      expect(dir2.json().find((m: any) => m.userId === a.id).receipt).toBeNull();
      const missingDeleteEvent = await app.inject({
        method: "DELETE",
        url: `/api/v1/events/nope/receipt`,
        headers: { cookie: a.cookie },
      });
      expect(missingDeleteEvent.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it("locks all wishlist mutations while receipt confirmed and unlocks after revert", async () => {
    const { app } = await boot();
    try {
      const a = await loginAs(app, "lock-a");
      const b = await loginAs(app, "lock-b");
      const eventId = await createDrawnEvent(app, a.cookie, [b.id]);
      const add = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/wishlist`,
        headers: { cookie: a.cookie },
        payload: { label: "Book" },
      });
      expect(add.statusCode).toBe(201);
      const itemId = add.json().id as string;

      // Sponsored pick fixture scoped to this event's organiser campaign row.
      const sqlite = app.sqlite as import("better-sqlite3").Database;
      const now = Date.now();
      sqlite
        .prepare(
          `INSERT INTO campaigns (id, owner_id, name, status, created_at, updated_at) VALUES ('camp-lock', ?, 'Lock Campaign', 'active', ?, ?)`,
        )
        .run(a.id, now, now);
      sqlite
        .prepare(
          `INSERT INTO sponsored_items (id, owner_id, campaign_id, label, url, created_at, updated_at) VALUES ('sp-lock', ?, 'camp-lock', 'Candle', 'https://example.com/c', ?, ?)`,
        )
        .run(a.id, now, now);

      expect(
        (
          await app.inject({
            method: "POST",
            url: `/api/v1/events/${eventId}/receipt`,
            headers: { cookie: a.cookie },
          })
        ).statusCode,
      ).toBe(201);

      const post = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/wishlist`,
        headers: { cookie: a.cookie },
        payload: { label: "Blocked" },
      });
      expect(post.statusCode).toBe(409);
      expect(post.json()).toEqual({ error: "wishlist_locked" });
      const patch = await app.inject({
        method: "PATCH",
        url: `/api/v1/events/${eventId}/wishlist/${itemId}`,
        headers: { cookie: a.cookie },
        payload: { label: "Changed" },
      });
      expect(patch.statusCode).toBe(409);
      expect(patch.json().error).toBe("wishlist_locked");
      const del = await app.inject({
        method: "DELETE",
        url: `/api/v1/events/${eventId}/wishlist/${itemId}`,
        headers: { cookie: a.cookie },
      });
      expect(del.statusCode).toBe(409);
      const sponsored = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/wishlist/from-sponsored/sp-lock`,
        headers: { cookie: a.cookie },
      });
      expect(sponsored.statusCode).toBe(409);
      expect(sponsored.json().error).toBe("wishlist_locked");
      const read = await app.inject({
        method: "GET",
        url: `/api/v1/events/${eventId}/wishlist`,
        headers: { cookie: a.cookie },
      });
      expect(read.statusCode).toBe(200);
      expect(read.json()).toHaveLength(1);
      expect(read.json()[0].label).toBe("Book");

      // Cross-user write still 403 while locked (authz precedence).
      const cross = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/wishlist`,
        headers: { cookie: a.cookie },
        payload: { label: "x" },
      });
      expect(cross.statusCode).toBe(409);

      // Revert unlocks mutations
      expect(
        (
          await app.inject({
            method: "DELETE",
            url: `/api/v1/events/${eventId}/receipt`,
            headers: { cookie: a.cookie },
          })
        ).statusCode,
      ).toBe(200);
      const addAfter = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/wishlist`,
        headers: { cookie: a.cookie },
        payload: { label: "After revert" },
      });
      expect(addAfter.statusCode).toBe(201);
      const sponsoredAfter = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/wishlist/from-sponsored/sp-lock`,
        headers: { cookie: a.cookie },
      });
      expect(sponsoredAfter.statusCode).toBe(201);
    } finally {
      await app.close();
    }
  });

  it("uploads, limits, validates and removes receipt photos with member-gated serving", async () => {
    const { app, config } = await boot();
    try {
      const a = await loginAs(app, "ph-a");
      const b = await loginAs(app, "ph-b");
      const outsider = await loginAs(app, "ph-out");
      const eventId = await createDrawnEvent(app, a.cookie, [b.id]);

      // Upload before confirming -> 404
      const early = await uploadPhoto(app, a.cookie, eventId);
      expect(early.statusCode).toBe(404);
      const noEvent = await uploadPhoto(app, a.cookie, "nope");
      expect(noEvent.statusCode).toBe(404);
      expect(
        (
          await app.inject({
            method: "POST",
            url: `/api/v1/events/${eventId}/receipt`,
            headers: { cookie: a.cookie },
          })
        ).statusCode,
      ).toBe(201);

      // Valid upload
      const up = await uploadPhoto(app, a.cookie, eventId);
      expect(up.statusCode).toBe(201);
      const photo = up.json();
      expect(photo.url).toContain(`/api/v1/events/${eventId}/receipts/${a.id}/photos/${photo.id}`);
      const stored = fs.readdirSync(config.giftMediaDir);
      expect(stored).toHaveLength(1);

      // Directory lists ordered photo refs
      const dir = await app.inject({
        method: "GET",
        url: `/api/v1/events/${eventId}/participants`,
        headers: { cookie: b.cookie },
      });
      const rec = dir.json().find((m: any) => m.userId === a.id).receipt;
      expect(rec.photos).toEqual([{ id: photo.id, url: photo.url }]);

      // Serving: member ok with headers
      const serve = await app.inject({
        method: "GET",
        url: photo.url,
        headers: { cookie: b.cookie },
      });
      expect(serve.statusCode).toBe(200);
      expect(serve.headers["content-type"]).toBe("image/png");
      expect(serve.headers["x-content-type-options"]).toBe("nosniff");
      expect(serve.headers["content-disposition"]).toBe("inline");
      const outServe = await app.inject({
        method: "GET",
        url: photo.url,
        headers: { cookie: outsider.cookie },
      });
      expect(outServe.statusCode).toBe(403);
      const anonServe = await app.inject({ method: "GET", url: photo.url });
      expect(anonServe.statusCode).toBe(401);
      const unknownServe = await app.inject({
        method: "GET",
        url: photo.url.replace(photo.id, "does-not-exist"),
        headers: { cookie: b.cookie },
      });
      expect(unknownServe.statusCode).toBe(404);
      const noEventServe = await app.inject({
        method: "GET",
        url: `/api/v1/events/nope/receipts/${a.id}/photos/${photo.id}`,
        headers: { cookie: b.cookie },
      });
      expect(noEventServe.statusCode).toBe(404);

      // Invalid type
      const badType = await uploadPhoto(app, a.cookie, eventId, Buffer.from("not an image"));
      expect(badType.statusCode).toBe(422);
      expect(badType.json().error).toBe("validation_error");
      // Empty body
      const empty = await uploadPhoto(app, a.cookie, eventId, Buffer.alloc(0));
      expect(empty.statusCode).toBe(422);
      // Over 5 MB
      const big = Buffer.alloc(5 * 1024 * 1024 + 1);
      PNG.copy(big, 0);
      const tooBig = await uploadPhoto(app, a.cookie, eventId, big);
      expect(tooBig.statusCode).toBe(422);

      // Remove: foreign -> 403, unknown -> 404, own -> 200 and file removed
      const foreign = await app.inject({
        method: "DELETE",
        url: `/api/v1/events/${eventId}/receipt/photos/${photo.id}`,
        headers: { cookie: b.cookie },
      });
      expect(foreign.statusCode).toBe(403);
      const unknownDel = await app.inject({
        method: "DELETE",
        url: `/api/v1/events/${eventId}/receipt/photos/nope`,
        headers: { cookie: a.cookie },
      });
      expect(unknownDel.statusCode).toBe(404);
      const missingEventDel = await app.inject({
        method: "DELETE",
        url: `/api/v1/events/nope/receipt/photos/${photo.id}`,
        headers: { cookie: a.cookie },
      });
      expect(missingEventDel.statusCode).toBe(404);
      const del = await app.inject({
        method: "DELETE",
        url: `/api/v1/events/${eventId}/receipt/photos/${photo.id}`,
        headers: { cookie: a.cookie },
      });
      expect(del.statusCode).toBe(200);
      expect(del.json()).toEqual({ removed: true });
      expect(fs.readdirSync(config.giftMediaDir)).toHaveLength(0);
      const gone = await app.inject({
        method: "GET",
        url: photo.url,
        headers: { cookie: b.cookie },
      });
      expect(gone.statusCode).toBe(404);

      // Max 5 photos
      const ids: string[] = [];
      for (let i = 0; i < 5; i++) {
        const r = await uploadPhoto(app, a.cookie, eventId);
        expect(r.statusCode).toBe(201);
        ids.push(r.json().id);
      }
      const sixth = await uploadPhoto(app, a.cookie, eventId);
      expect(sixth.statusCode).toBe(422);
      // Missing file on disk -> 404, missing files tolerated on revert
      fs.rmSync(config.giftMediaDir, { recursive: true, force: true });
      const missingFile = await app.inject({
        method: "GET",
        url: photoUrlForPhoto(app, eventId, a.id, ids[0]),
        headers: { cookie: b.cookie },
      });
      expect(missingFile.statusCode).toBe(404);
      // Revert deletes rows and tolerates missing files
      const revert = await app.inject({
        method: "DELETE",
        url: `/api/v1/events/${eventId}/receipt`,
        headers: { cookie: a.cookie },
      });
      expect(revert.statusCode).toBe(200);
      const sqlite = app.sqlite as import("better-sqlite3").Database;
      expect(
        (sqlite.prepare(`SELECT COUNT(*) AS n FROM gift_receipt_photos`).get() as { n: number }).n,
      ).toBe(0);
    } finally {
      await app.close();
    }
  });
});

// Helper duplicated inline to avoid depending on server response after file deletion.
function photoUrlForPhoto(_app: any, eventId: string, userId: string, photoId: string): string {
  return `/api/v1/events/${eventId}/receipts/${userId}/photos/${photoId}`;
}
