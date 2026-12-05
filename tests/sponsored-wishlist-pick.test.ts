import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";

function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    ...process.env,
    NODE_ENV: "test",
    PORT: "32311",
    APP_ORIGIN: "http://localhost:32311",
    DATABASE_PATH: ":memory:",
    SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
    BRICK_ENABLED: "false",
    ADS_MEDIA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "santa-pick-")),
    ...extra,
  } as NodeJS.ProcessEnv);
}

async function boot() {
  const { app } = await buildApp({
    config: testConfig({ DEV_LOGIN: "true" }),
    skipOidcDiscovery: true,
  });
  return app;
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

function setKnight(app: any, userId: string) {
  const sqlite = app.sqlite as import("better-sqlite3").Database;
  sqlite.prepare(`UPDATE users SET is_knight = 1 WHERE id = ?`).run(userId);
}

async function makeMarketer(app: any, name: string) {
  const u = await loginAs(app, name);
  setKnight(app, u.id);
  const req = await app.inject({
    method: "POST",
    url: "/api/v1/marketer/request",
    headers: { cookie: u.cookie },
    payload: { brickAttest: "I take the blue brick" },
  });
  expect(req.statusCode).toBe(200);
  return u;
}

async function makeEventWithMember(app: any, ownerCookie: string, memberId: string) {
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/events",
    headers: { cookie: ownerCookie },
    payload: { name: "Friends 2026", budgetAmount: 25 },
  });
  expect(created.statusCode).toBe(201);
  const ev = created.json();
  await app.inject({
    method: "POST",
    url: `/api/v1/events/${ev.id}/participants`,
    headers: { cookie: ownerCookie },
    payload: { userId: memberId },
  });
  await app.inject({
    method: "POST",
    url: `/api/v1/events/${ev.id}/publish`,
    headers: { cookie: ownerCookie },
  });
  return ev;
}

describe("sponsored wishlist pick", () => {
  it("rejects non-marketer writes and validates payload", async () => {
    const app = await boot();
    try {
      const plain = await loginAs(app, "plainpick");
      const list = await app.inject({
        method: "GET",
        url: "/api/v1/sponsored-items",
        headers: { cookie: plain.cookie },
      });
      expect(list.statusCode).toBe(200);
      expect(list.json().items).toEqual([]);

      const denied = await app.inject({
        method: "POST",
        url: "/api/v1/sponsored-items",
        headers: { cookie: plain.cookie },
        payload: { label: "x" },
      });
      expect([401, 403].includes(denied.statusCode)).toBe(true);

      const m = await makeMarketer(app, "markpick");
      const noCamp = await app.inject({
        method: "POST",
        url: "/api/v1/sponsored-items",
        headers: { cookie: m.cookie },
        payload: { label: "Candle" },
      });
      expect(noCamp.statusCode).toBe(409);

      const camp = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns",
        headers: { cookie: m.cookie },
        payload: { name: "Holiday Gift Guide 2026" },
      });
      expect(camp.statusCode).toBe(201);

      const badLabel = await app.inject({
        method: "POST",
        url: "/api/v1/sponsored-items",
        headers: { cookie: m.cookie },
        payload: { label: "" },
      });
      expect(badLabel.statusCode).toBe(422);

      const badUrl = await app.inject({
        method: "POST",
        url: "/api/v1/sponsored-items",
        headers: { cookie: m.cookie },
        payload: { label: "Candle", url: "http://insecure.example/x" },
      });
      expect(badUrl.statusCode).toBe(422);
    } finally {
      await app.close();
    }
  });

  it("sets/replaces a single pick and one-click adds to wishlist; close hides pick", async () => {
    const app = await boot();
    try {
      const m = await makeMarketer(app, "markpick2");
      const member = await loginAs(app, "memberpick");
      const ev = await makeEventWithMember(app, m.cookie, member.id);
      const camp = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns",
        headers: { cookie: m.cookie },
        payload: { name: "Holiday Gift Guide 2026" },
      });
      const campaignId = camp.json().id as string;

      const first = await app.inject({
        method: "POST",
        url: "/api/v1/sponsored-items",
        headers: { cookie: m.cookie },
        payload: {
          label: "Artisan Cedarwood Candle Trio",
          url: "https://hearthcraft.example/candles",
        },
      });
      expect(first.statusCode).toBe(201);
      const pickId = first.json().id as string;

      const second = await app.inject({
        method: "POST",
        url: "/api/v1/sponsored-items",
        headers: { cookie: m.cookie },
        payload: { label: "Replacement Socks", url: "https://example.com/socks" },
      });
      expect(second.statusCode).toBe(201);
      const list = await app.inject({
        method: "GET",
        url: "/api/v1/sponsored-items",
        headers: { cookie: member.cookie },
      });
      expect(list.json().items).toHaveLength(1);
      expect(list.json().items[0].label).toBe("Replacement Socks");
      const liveId = list.json().items[0].id as string;
      expect(liveId).not.toBe(pickId);

      const add = await app.inject({
        method: "POST",
        url: `/api/v1/events/${ev.id}/wishlist/from-sponsored/${liveId}`,
        headers: { cookie: member.cookie },
      });
      expect(add.statusCode).toBe(201);
      expect(add.json().sponsoredId).toBe(liveId);

      const bad = await app.inject({
        method: "POST",
        url: `/api/v1/events/${ev.id}/wishlist/from-sponsored/nope`,
        headers: { cookie: member.cookie },
      });
      expect(bad.statusCode).toBe(404);

      const stats = await app.inject({
        method: "GET",
        url: `/api/v1/campaigns/${campaignId}/stats`,
        headers: { cookie: m.cookie },
      });
      expect(stats.statusCode).toBe(200);
      expect(stats.json().sponsored.totals.adds).toBe(1);
      // Sponsored adds must not inflate banner clicks.
      expect(stats.json().totals.clicks).toBe(0);

      await app.inject({
        method: "POST",
        url: `/api/v1/campaigns/${campaignId}/close`,
        headers: { cookie: m.cookie },
      });
      const after = await app.inject({
        method: "GET",
        url: "/api/v1/sponsored-items",
        headers: { cookie: member.cookie },
      });
      expect(after.json().items).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
