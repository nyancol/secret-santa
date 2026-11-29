import { describe, expect, it, vi, afterEach } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  normalizeCountry,
  validateAddress,
  validatePostalCode,
} from "../src/addresses/validation.js";
import { clearAddressCache } from "../src/addresses/routes.js";

function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    ...process.env,
    NODE_ENV: "test",
    PORT: "32311",
    APP_ORIGIN: "http://localhost:32311",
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

async function loginAs(app: any, name: string) {
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/dev-login",
    payload: { user: name },
  });
  expect(login.statusCode).toBe(200);
  const setCookie = login.headers["set-cookie"];
  const cookie = (Array.isArray(setCookie) ? setCookie[0] : (setCookie as string)).split(";")[0];
  return { cookie };
}

afterEach(() => {
  vi.unstubAllGlobals();
  clearAddressCache();
});

describe("address validation (FR/IE)", () => {
  it("normalizes country names", () => {
    expect(normalizeCountry("FR")).toBe("FR");
    expect(normalizeCountry("France")).toBe("FR");
    expect(normalizeCountry("IE")).toBe("IE");
    expect(normalizeCountry("Ireland")).toBe("IE");
    expect(normalizeCountry("Irlande")).toBe("IE");
    expect(normalizeCountry("Germany")).toBe("OTHER");
    expect(normalizeCountry("")).toBe("");
  });

  it("validates French postal codes", () => {
    expect(validatePostalCode("75001", "FR")).toBeNull();
    expect(validatePostalCode("20000", "FR")).toBeNull();
    expect(validatePostalCode("7501", "FR")).not.toBeNull();
    expect(validatePostalCode("ABCDE", "FR")).not.toBeNull();
  });

  it("validates Irish Eircodes", () => {
    expect(validatePostalCode("D02 X285", "IE")).toBeNull();
    expect(validatePostalCode("d02x285", "IE")).toBeNull();
    expect(validatePostalCode("A92 P3FY", "IE")).toBeNull();
    expect(validatePostalCode("75", "IE")).not.toBeNull();
    expect(validatePostalCode("D02", "IE")).not.toBeNull();
  });

  it("accepts empty optional address", () => {
    expect(validateAddress({})).toEqual({});
    expect(validateAddress({ city: "Lyon", country: "FR" })).toEqual({});
  });
});

describe("addresses suggest proxy", () => {
  it("requires at least 3 chars", async () => {
    const app = await boot();
    try {
      const { cookie } = await loginAs(app, "suggester");
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/addresses/suggest?q=ab",
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ suggestions: [] });
    } finally {
      await app.close();
    }
  });

  it("maps BAN results for FR", async () => {
    const app = await boot();
    try {
      const { cookie } = await loginAs(app, "fr-user");
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          expect(String(url)).toContain("api-adresse.data.gouv.fr");
          return {
            ok: true,
            json: async () => ({
              features: [
                {
                  properties: {
                    label: "10 Rue de la Paix 75002 Paris",
                    name: "10 Rue de la Paix",
                    postcode: "75002",
                    city: "Paris",
                  },
                },
              ],
            }),
          };
        }),
      );
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/addresses/suggest?q=10%20rue%20de%20la%20paix&country=France",
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().suggestions[0]).toMatchObject({
        city: "Paris",
        postalCode: "75002",
        country: "France",
        source: "ban",
      });
    } finally {
      await app.close();
    }
  });

  it("maps Photon results and filters IE", async () => {
    const app = await boot();
    try {
      const { cookie } = await loginAs(app, "ie-user");
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          expect(String(url)).toContain("photon.komoot.io");
          return {
            ok: true,
            json: async () => ({
              features: [
                {
                  properties: {
                    name: "Grafton Street",
                    housenumber: "10",
                    street: "Grafton Street",
                    city: "Dublin",
                    postcode: "D02 X285",
                    country: "Ireland",
                    countrycode: "IE",
                  },
                },
                {
                  properties: {
                    name: "Grafton Street",
                    city: "Paris",
                    country: "France",
                    countrycode: "FR",
                  },
                },
              ],
            }),
          };
        }),
      );
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/addresses/suggest?q=grafton&country=Ireland",
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().suggestions).toHaveLength(1);
      expect(res.json().suggestions[0]).toMatchObject({
        street: "10 Grafton Street",
        city: "Dublin",
        source: "photon",
      });
    } finally {
      await app.close();
    }
  });

  it("scopes Photon street suggestions to the entered city", async () => {
    const app = await boot();
    try {
      const { cookie } = await loginAs(app, "scoped-user");
      const seen: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          seen.push(String(url));
          return {
            ok: true,
            json: async () => ({
              features: [
                {
                  properties: {
                    name: "10 Grafton Street",
                    housenumber: "10",
                    street: "Grafton Street",
                    city: "Dublin",
                    postcode: "D02 X285",
                    country: "Ireland",
                    countrycode: "IE",
                  },
                },
                {
                  properties: {
                    name: "10 Grafton Street",
                    housenumber: "10",
                    street: "Grafton Street",
                    city: "Cork",
                    postcode: "T12 ABCD",
                    country: "Ireland",
                    countrycode: "IE",
                  },
                },
              ],
            }),
          };
        }),
      );
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/addresses/suggest?q=grafton&country=Ireland&city=Dublin",
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().suggestions).toHaveLength(1);
      expect(res.json().suggestions[0]).toMatchObject({ city: "Dublin" });
      expect(seen[0]).toContain(encodeURIComponent("grafton Dublin"));
    } finally {
      await app.close();
    }
  });

  it("forwards the city to BAN for FR street searches", async () => {
    const app = await boot();
    try {
      const { cookie } = await loginAs(app, "ban-city-user");
      const seen: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          seen.push(String(url));
          return {
            ok: true,
            json: async () => ({
              features: [
                {
                  properties: {
                    label: "10 Rue de la Paix 69002 Lyon",
                    name: "10 Rue de la Paix",
                    postcode: "69002",
                    city: "Lyon",
                  },
                },
              ],
            }),
          };
        }),
      );
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/addresses/suggest?q=10%20rue%20de%20la%20paix&country=France&city=Lyon",
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().suggestions[0]).toMatchObject({ city: "Lyon" });
      expect(seen[0]).toContain(encodeURIComponent("10 rue de la paix Lyon"));
    } finally {
      await app.close();
    }
  });

  it("does not mistake a BAN municipality for a street", async () => {
    const app = await boot();
    try {
      const { cookie } = await loginAs(app, "ban-municipality-user");
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: true,
          json: async () => ({
            features: [
              {
                properties: {
                  label: "Lyon 69000 Lyon",
                  type: "municipality",
                  name: "Lyon",
                  postcode: "69000",
                  city: "Lyon",
                },
              },
            ],
          }),
        })),
      );
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/addresses/suggest?q=Lyon&country=France&city=Lyon",
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().suggestions[0]).toMatchObject({ city: "Lyon", street: null });
    } finally {
      await app.close();
    }
  });

  it("does not mistake a Photon place for a street", async () => {
    const app = await boot();
    try {
      const { cookie } = await loginAs(app, "photon-place-user");
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: true,
          json: async () => ({
            features: [
              {
                properties: {
                  name: "Dublin",
                  city: "Dublin",
                  country: "Ireland",
                  countrycode: "IE",
                },
              },
            ],
          }),
        })),
      );
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/addresses/suggest?q=Dublin&country=Ireland&city=Dublin",
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().suggestions[0]).toMatchObject({ city: "Dublin", street: null });
    } finally {
      await app.close();
    }
  });

  it("caches city-scoped queries separately", async () => {
    const app = await boot();
    try {
      const { cookie } = await loginAs(app, "cache-city-user");
      const fetchMock = vi.fn(async () => ({
        ok: true,
        json: async () => ({ features: [] }),
      }));
      vi.stubGlobal("fetch", fetchMock);
      const base = "/api/v1/addresses/suggest?q=grafton&country=Ireland";
      await app.inject({ method: "GET", url: `${base}&city=Dublin`, headers: { cookie } });
      await app.inject({ method: "GET", url: `${base}&city=Cork`, headers: { cookie } });
      await app.inject({ method: "GET", url: `${base}&city=Dublin`, headers: { cookie } });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });

  it("degrades to empty on provider failure", async () => {
    const app = await boot();
    try {
      const { cookie } = await loginAs(app, "offline-user");
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          throw new Error("network down");
        }),
      );
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/addresses/suggest?q=grafton%20street&country=Ireland",
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ suggestions: [] });
    } finally {
      await app.close();
    }
  });
});

describe("profile address validation", () => {
  it("422 on bad FR postal code with details", async () => {
    const app = await boot();
    try {
      const alice = await loginAs(app, "alice-fr");
      const bob = await loginAs(app, "bob-fr");
      const ev = (
        await app.inject({
          method: "POST",
          url: "/api/v1/events",
          headers: { cookie: alice.cookie },
          payload: { name: "Friends 2026", budgetAmount: 25, budgetCurrency: "EUR" },
        })
      ).json();
      await app.inject({
        method: "POST",
        url: `/api/v1/events/${ev.id}/participants`,
        headers: { cookie: alice.cookie },
        payload: { userId: "00000000-0000-0000-0000-000000000000" },
      });
      // Add bob via users lookup: need bob id via /api/auth/me
      const me = await app.inject({
        method: "GET",
        url: "/api/auth/me",
        headers: { cookie: bob.cookie },
      });
      const bobId = me.json().id;
      await app.inject({
        method: "POST",
        url: `/api/v1/events/${ev.id}/participants`,
        headers: { cookie: alice.cookie },
        payload: { userId: bobId },
      });
      await app.inject({
        method: "POST",
        url: `/api/v1/events/${ev.id}/publish`,
        headers: { cookie: alice.cookie },
      });
      const bad = await app.inject({
        method: "PUT",
        url: `/api/v1/events/${ev.id}/profile`,
        headers: { cookie: bob.cookie },
        payload: { country: "France", postalCode: "ABC", city: "Paris" },
      });
      expect(bad.statusCode).toBe(422);
      expect(bad.json().details?.postalCode).toMatch(/5 digits/);
      // valid FR passes
      const good = await app.inject({
        method: "PUT",
        url: `/api/v1/events/${ev.id}/profile`,
        headers: { cookie: bob.cookie },
        payload: {
          addressLine1: "10 Rue de la Paix",
          city: "Paris",
          postalCode: "75002",
          country: "France",
        },
      });
      expect(good.statusCode).toBe(200);
      // valid IE passes
      const ie = await app.inject({
        method: "PUT",
        url: `/api/v1/events/${ev.id}/profile`,
        headers: { cookie: bob.cookie },
        payload: {
          addressLine1: "10 Grafton Street",
          city: "Dublin",
          postalCode: "D02 X285",
          country: "Ireland",
        },
      });
      expect(ie.statusCode).toBe(200);
      // bad IE fails
      const badIe = await app.inject({
        method: "PUT",
        url: `/api/v1/events/${ev.id}/profile`,
        headers: { cookie: bob.cookie },
        payload: { country: "Ireland", postalCode: "12", city: "Dublin" },
      });
      expect(badIe.statusCode).toBe(422);
      expect(badIe.json().details?.postalCode).toMatch(/Eircode/);
    } finally {
      await app.close();
    }
  });
});
