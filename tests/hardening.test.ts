import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { getDb, getSqlite, requireUserId } from "../src/db/access.js";
import { HttpError, forbidden, isHttpError, notFound, unauthorized } from "../src/http/errors.js";
import { AddressCache } from "../src/addresses/cache.js";
import { signSession, verifySession } from "../src/auth/session.js";

function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    ...process.env,
    NODE_ENV: "test",
    PORT: "32399",
    APP_ORIGIN: "http://localhost:32399",
    DATABASE_PATH: ":memory:",
    SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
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

describe("http errors", () => {
  it("helpers carry status + code", () => {
    expect(unauthorized().statusCode).toBe(401);
    expect(forbidden().code).toBe("forbidden");
    expect(notFound().statusCode).toBe(404);
    expect(isHttpError(new HttpError(422, "validation_error"))).toBe(true);
    expect(isHttpError(new Error("nope"))).toBe(false);
  });
});

describe("db accessors", () => {
  it("requireUserId throws 401 without a session", () => {
    try {
      requireUserId({} as never);
      expect.unreachable();
    } catch (err) {
      expect(isHttpError(err)).toBe(true);
      expect((err as HttpError).statusCode).toBe(401);
    }
  });

  it("getSqlite/getDb expose decorated handles", async () => {
    const app = await boot();
    try {
      expect(getSqlite(app).prepare).toBeTypeOf("function");
      expect(getDb(app).select).toBeTypeOf("function");
    } finally {
      await app.close();
    }
  });
});

describe("session", () => {
  it("round-trips and rejects wrong secret", async () => {
    const token = await signSession("test-only-secret-32-chars-minimum!!", "user-1");
    await expect(verifySession("test-only-secret-32-chars-minimum!!", token)).resolves.toBe(
      "user-1",
    );
    await expect(verifySession("wrong-secret-32-chars-minimum!!!!!!", token)).resolves.toBeNull();
    await expect(verifySession("test-only-secret-32-chars-minimum!!", "junk")).resolves.toBeNull();
  });
});

describe("address cache", () => {
  it("hits, expires, and evicts oldest-first (no cliff)", () => {
    let now = 1_000;
    const cache = new AddressCache(2, 60_000, () => now);
    const a = [
      {
        label: "A",
        street: null,
        city: null,
        postalCode: null,
        country: null as null,
        source: "ban" as const,
      },
    ];
    cache.set("k1", a);
    cache.set("k2", a);
    expect(cache.get("k1")).toEqual(a);
    cache.set("k3", a); // evicts k1 (oldest), keeps k2
    expect(cache.get("k1")).toBeNull();
    expect(cache.get("k2")).toEqual(a);
    now += 61_000; // TTL expiry
    expect(cache.get("k2")).toBeNull();
  });
});

describe("wishlist reorder", () => {
  it("PATCH position reorders siblings", async () => {
    const app = await boot();
    try {
      const alice = await loginAs(app, "alice");
      const ev = (
        await app.inject({
          method: "POST",
          url: "/api/v1/events",
          headers: { cookie: alice.cookie },
          payload: { name: "Reorder", budgetAmount: 10 },
        })
      ).json();
      const ids: string[] = [];
      for (const label of ["one", "two", "three"]) {
        const res = await app.inject({
          method: "POST",
          url: `/api/v1/events/${ev.id}/wishlist`,
          headers: { cookie: alice.cookie },
          payload: { label },
        });
        expect(res.statusCode).toBe(201);
        ids.push(res.json().id as string);
      }
      const patch = await app.inject({
        method: "PATCH",
        url: `/api/v1/events/${ev.id}/wishlist/${ids[2]}`,
        headers: { cookie: alice.cookie },
        payload: { position: 0 },
      });
      expect(patch.statusCode).toBe(200);
      const list = await app.inject({
        method: "GET",
        url: `/api/v1/events/${ev.id}/wishlist`,
        headers: { cookie: alice.cookie },
      });
      expect(list.json().map((i: { label: string }) => i.label)).toEqual(["three", "one", "two"]);
    } finally {
      await app.close();
    }
  });
});

describe("participants remove validation", () => {
  it("DELETE without userId is 422", async () => {
    const app = await boot();
    try {
      const alice = await loginAs(app, "alice");
      const ev = (
        await app.inject({
          method: "POST",
          url: "/api/v1/events",
          headers: { cookie: alice.cookie },
          payload: { name: "Val", budgetAmount: 10 },
        })
      ).json();
      const res = await app.inject({
        method: "DELETE",
        url: `/api/v1/events/${ev.id}/participants`,
        headers: { cookie: alice.cookie },
        payload: {},
      });
      expect(res.statusCode).toBe(422);
    } finally {
      await app.close();
    }
  });
});
