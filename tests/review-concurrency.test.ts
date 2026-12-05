import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createSeededRng, DrawImpossibleError, solveDraw } from "../src/events/draw.js";

function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    ...process.env,
    NODE_ENV: "test",
    PORT: "32321",
    APP_ORIGIN: "http://localhost:32321",
    DATABASE_PATH: ":memory:",
    SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
    BRICK_ENABLED: "false",
    ADS_MEDIA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "santa-review-")),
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

describe("draw solver properties (fast-check)", () => {
  const arbDrawInput = fc
    .record({
      ids: fc.uniqueArray(fc.uuid(), { minLength: 2, maxLength: 8 }),
      // Exclusion pairs over the same id pool; self-pairs are filtered out
      // (the route layer rejects giver == recipient with 422).
      rawExclusions: fc.array(
        fc.tuple(fc.integer({ min: 0, max: 7 }), fc.integer({ min: 0, max: 7 })),
        { maxLength: 10 },
      ),
      seed: fc.integer({ min: 0, max: 1 << 30 }),
    })
    .map(({ ids, rawExclusions, seed }) => {
      const excluded = new Set<string>();
      for (const [a, b] of rawExclusions) {
        const g = ids[a % ids.length];
        const r = ids[b % ids.length];
        if (g !== r) excluded.add(`${g}>${r}`);
      }
      return { ids, excluded, seed };
    });

  it("successful draws are deranged bijections respecting exclusions", () => {
    fc.assert(
      fc.property(arbDrawInput, ({ ids, excluded, seed }) => {
        let m: Map<string, string>;
        try {
          m = solveDraw(ids, excluded, createSeededRng(seed));
        } catch (err) {
          // The only acceptable failure mode is impossibility.
          expect(err).toBeInstanceOf(DrawImpossibleError);
          return;
        }
        expect(m.size).toBe(ids.length);
        // Bijection: every participant gives and receives exactly once.
        expect(new Set(m.keys())).toEqual(new Set(ids));
        expect(new Set(m.values())).toEqual(new Set(ids));
        for (const [giver, recipient] of m) {
          expect(giver).not.toBe(recipient);
          expect(excluded.has(`${giver}>${recipient}`)).toBe(false);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("publish concurrency (review: idempotency guard)", () => {
  it("concurrent double publish yields exactly one 200 and one 409", async () => {
    const app = await boot();
    try {
      const org = await loginAs(app, "burstorg");
      const member = await loginAs(app, "burstmember");
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/events",
        headers: { cookie: org.cookie },
        payload: { name: "Burst 2026", budgetAmount: 20 },
      });
      expect(created.statusCode).toBe(201);
      const eventId = created.json().id as string;
      const added = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/participants`,
        headers: { cookie: org.cookie },
        payload: { userId: member.id },
      });
      expect(added.statusCode).toBe(201);

      const [first, second] = await Promise.all([
        app.inject({
          method: "POST",
          url: `/api/v1/events/${eventId}/publish`,
          headers: { cookie: org.cookie },
        }),
        app.inject({
          method: "POST",
          url: `/api/v1/events/${eventId}/publish`,
          headers: { cookie: org.cookie },
        }),
      ]);
      const codes = [first.statusCode, second.statusCode].sort();
      expect(codes).toEqual([200, 409]);
      const loser = first.statusCode === 409 ? first : second;
      expect(loser.json()).toEqual({ error: "already_drawn" });

      // Draw committed exactly once: both members resolve a giftee.
      for (const u of [org, member]) {
        const giftee = await app.inject({
          method: "GET",
          url: `/api/v1/events/${eventId}/my-giftee`,
          headers: { cookie: u.cookie },
        });
        expect(giftee.statusCode).toBe(200);
      }
    } finally {
      await app.close();
    }
  });
});

describe("from-sponsored double submit (review: no idempotency key)", () => {
  function setKnight(app: any, userId: string) {
    const sqlite = app.sqlite as import("better-sqlite3").Database;
    sqlite.prepare(`UPDATE users SET is_knight = 1 WHERE id = ?`).run(userId);
  }

  it("documents current behavior: second add creates a second row", async () => {
    const app = await boot();
    try {
      const mark = await loginAs(app, "dupmark");
      setKnight(app, mark.id);
      const req = await app.inject({
        method: "POST",
        url: "/api/v1/marketer/request",
        headers: { cookie: mark.cookie },
        payload: { brickAttest: "I take the blue brick" },
      });
      expect(req.statusCode).toBe(200);
      const member = await loginAs(app, "dupmember");
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/events",
        headers: { cookie: mark.cookie },
        payload: { name: "Dup 2026", budgetAmount: 25 },
      });
      const eventId = created.json().id as string;
      await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/participants`,
        headers: { cookie: mark.cookie },
        payload: { userId: member.id },
      });
      const pub = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/publish`,
        headers: { cookie: mark.cookie },
      });
      expect(pub.statusCode).toBe(200);
      const camp = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns",
        headers: { cookie: mark.cookie },
        payload: { name: "Dup Guide" },
      });
      expect(camp.statusCode).toBe(201);
      const pick = await app.inject({
        method: "POST",
        url: "/api/v1/sponsored-items",
        headers: { cookie: mark.cookie },
        payload: { label: "Dup Candle", url: "https://example.com/dup" },
      });
      expect(pick.statusCode).toBe(201);
      const pickId = pick.json().id as string;

      const url = `/api/v1/events/${eventId}/wishlist/from-sponsored/${pickId}`;
      const one = await app.inject({ method: "POST", url, headers: { cookie: member.cookie } });
      const two = await app.inject({ method: "POST", url, headers: { cookie: member.cookie } });
      // No idempotency key: both succeed with distinct wishlist rows.
      // If this is ever deduplicated, update this test to expect 200/409.
      expect(one.statusCode).toBe(201);
      expect(two.statusCode).toBe(201);
      expect(one.json().id).not.toBe(two.json().id);

      const list = await app.inject({
        method: "GET",
        url: `/api/v1/events/${eventId}/wishlist`,
        headers: { cookie: member.cookie },
      });
      const mine = (list.json() as unknown[]).filter(
        (w) => (w as { sponsoredId?: string }).sponsoredId === pickId,
      );
      expect(mine).toHaveLength(2);
    } finally {
      await app.close();
    }
  });
});
