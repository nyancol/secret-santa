import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { cleanPictureUrl, findOrCreateUserBySub } from "../src/auth/users.js";
import { loadConfig } from "../src/config.js";
import { MIGRATIONS, openDb, runMigrations } from "../src/db/index.js";
import { oidcProfileUrl } from "../src/auth/oidc.js";

function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    ...process.env,
    NODE_ENV: "test",
    PORT: "32299",
    APP_ORIGIN: "http://localhost:32299",
    DATABASE_PATH: ":memory:",
    SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
    ...extra,
  } as NodeJS.ProcessEnv);
}

async function boot(extra: Record<string, string> = {}) {
  const { app } = await buildApp({
    config: testConfig({ DEV_LOGIN: "true", ...extra }),
    skipOidcDiscovery: true,
  });
  return app;
}

async function loginAs(
  app: any,
  name: string,
  extra: Record<string, string> = {},
): Promise<{ cookie: string; id: string }> {
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/dev-login",
    payload: { user: name, ...extra },
  });
  expect(login.statusCode).toBe(200);
  const setCookie = login.headers["set-cookie"];
  const cookie = (Array.isArray(setCookie) ? setCookie[0] : (setCookie as string)).split(";")[0];
  const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
  return { cookie, id: me.json().id as string };
}

const PIC = "https://pocket.example/api/users/u-1/profile-picture.png";

describe("oidcProfileUrl (header profile link)", () => {
  it("joins the account page path onto the issuer, tolerating a trailing slash", () => {
    expect(oidcProfileUrl("https://pocketid.patates.club")).toBe(
      "https://pocketid.patates.club/settings/account",
    );
    expect(oidcProfileUrl("https://pocketid.patates.club/")).toBe(
      "https://pocketid.patates.club/settings/account",
    );
  });

  it("is null without an issuer (dev login) or an invalid URL", () => {
    expect(oidcProfileUrl("")).toBe(null);
    expect(oidcProfileUrl("   ")).toBe(null);
    expect(oidcProfileUrl("not a url")).toBe(null);
  });

  it("only serves http(s) issuers", () => {
    expect(oidcProfileUrl("ftp://pocket.example")).toBe(null);
    expect(oidcProfileUrl("javascript:alert(1)")).toBe(null);
  });

  it("/api/auth/me exposes the IdP account page for the header link", async () => {
    // Gated on oidcEnabled: issuer + client id together.
    const app = await boot({
      OIDC_ISSUER: "https://pocket.example",
      OIDC_CLIENT_ID: "test-client",
      OIDC_CLIENT_SECRET: "test-secret",
    });
    try {
      const alice = await loginAs(app, "alice");
      const me = await app.inject({
        method: "GET",
        url: "/api/auth/me",
        headers: { cookie: alice.cookie },
      });
      expect(me.json().profileUrl).toBe("https://pocket.example/settings/account");
    } finally {
      await app.close();
    }
  });

  it("/api/auth/me has no profileUrl when no issuer is configured", async () => {
    const app = await boot();
    try {
      const alice = await loginAs(app, "alice");
      const me = await app.inject({
        method: "GET",
        url: "/api/auth/me",
        headers: { cookie: alice.cookie },
      });
      expect(me.json().profileUrl).toBe(null);
    } finally {
      await app.close();
    }
  });

  it("/api/auth/me has no profileUrl when the issuer is set but OIDC is disabled", async () => {
    // Issuer without a client id: oidcEnabled is false, so no link is served.
    const app = await boot({ OIDC_ISSUER: "https://pocket.example" });
    try {
      const alice = await loginAs(app, "alice");
      const me = await app.inject({
        method: "GET",
        url: "/api/auth/me",
        headers: { cookie: alice.cookie },
      });
      expect(me.json().profileUrl).toBe(null);
    } finally {
      await app.close();
    }
  });
});

describe("cleanPictureUrl", () => {
  it("accepts trimmed http(s) URLs and normalizes them", () => {
    expect(cleanPictureUrl(` ${PIC} `)).toBe(PIC);
    expect(cleanPictureUrl("http://pocket.example/a.png")).toBe("http://pocket.example/a.png");
  });

  it("rejects non-URLs, wrong schemes, oversize and non-string values", () => {
    expect(cleanPictureUrl(undefined)).toBe(null);
    expect(cleanPictureUrl(null)).toBe(null);
    expect(cleanPictureUrl("")).toBe(null);
    expect(cleanPictureUrl("   ")).toBe(null);
    expect(cleanPictureUrl("not a url")).toBe(null);
    expect(cleanPictureUrl("/relative.png")).toBe(null);
    expect(cleanPictureUrl("javascript:alert(1)")).toBe(null);
    expect(cleanPictureUrl("data:image/png;base64,AAAA")).toBe(null);
    expect(cleanPictureUrl(`https://pocket.example/${"a".repeat(2100)}`)).toBe(null);
  });

  it("rejects URLs with a userinfo component (credentials never reach markup)", () => {
    expect(cleanPictureUrl("https://user:pass@pocket.example/a.png")).toBe(null);
    expect(cleanPictureUrl("https://user@pocket.example/a.png")).toBe(null);
    // Plain URL with credentials-looking path is fine.
    expect(cleanPictureUrl("https://pocket.example/user:pass/a.png")).toBe(
      "https://pocket.example/user:pass/a.png",
    );
  });
});

describe("user upsert avatar semantics", () => {
  function memDb() {
    const { sqlite, db } = openDb(":memory:");
    runMigrations(sqlite);
    return { sqlite, db };
  }

  it("stores a cleaned picture on create and update; undefined keeps; null clears", async () => {
    const { db, sqlite } = memDb();
    const id1 = await findOrCreateUserBySub(db, "sub-1", "Ann", null, {
      avatarUrl: ` ${PIC} `,
    });
    const row1 = sqlite.prepare(`SELECT avatar_url FROM users WHERE id = ?`).get(id1) as {
      avatar_url: string | null;
    };
    expect(row1.avatar_url).toBe(PIC);

    // New URL on next login overwrites.
    await findOrCreateUserBySub(db, "sub-1", "Ann", null, {
      avatarUrl: "https://pocket.example/new.png",
    });
    expect(
      (sqlite.prepare(`SELECT avatar_url FROM users WHERE id = ?`).get(id1) as any).avatar_url,
    ).toBe("https://pocket.example/new.png");

    // undefined (claim withheld by dev stub) leaves the stored URL untouched.
    await findOrCreateUserBySub(db, "sub-1", "Ann", null, {});
    expect(
      (sqlite.prepare(`SELECT avatar_url FROM users WHERE id = ?`).get(id1) as any).avatar_url,
    ).toBe("https://pocket.example/new.png");

    // null (OIDC login without a usable picture) clears it.
    await findOrCreateUserBySub(db, "sub-1", "Ann", null, { avatarUrl: null });
    expect(
      (sqlite.prepare(`SELECT avatar_url FROM users WHERE id = ?`).get(id1) as any).avatar_url,
    ).toBe(null);

    // Invalid claim values store null, never raw provider data.
    const id2 = await findOrCreateUserBySub(db, "sub-2", "Bo", null, {
      avatarUrl: "javascript:alert(1)",
    });
    expect(
      (sqlite.prepare(`SELECT avatar_url FROM users WHERE id = ?`).get(id2) as any).avatar_url,
    ).toBe(null);
  });
});

describe("avatarUrl exposure over the API", () => {
  it("dev login persists picture; /api/auth/me returns it; re-login without picture keeps it", async () => {
    const app = await boot();
    try {
      const alice = await loginAs(app, "alice", { picture: PIC });
      const me = await app.inject({
        method: "GET",
        url: "/api/auth/me",
        headers: { cookie: alice.cookie },
      });
      expect(me.json().avatarUrl).toBe(PIC);

      // A later login without the claim leaves it (dev stub contract).
      await app.inject({
        method: "POST",
        url: "/api/auth/dev-login",
        payload: { user: "alice" },
      });
      const me2 = await app.inject({
        method: "GET",
        url: "/api/auth/me",
        headers: { cookie: alice.cookie },
      });
      expect(me2.json().avatarUrl).toBe(PIC);

      // Invalid pictures store null instead of raw data.
      const evil = await loginAs(app, "evil", { picture: "javascript:alert(1)" });
      const meEvil = await app.inject({
        method: "GET",
        url: "/api/auth/me",
        headers: { cookie: evil.cookie },
      });
      expect(meEvil.json().avatarUrl).toBe(null);
    } finally {
      await app.close();
    }
  });

  it("GET /api/v1/users returns avatarUrl for the invite picker", async () => {
    const app = await boot();
    try {
      await loginAs(app, "alice", { picture: PIC });
      const bob = await loginAs(app, "bob"); // no picture
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/users",
        headers: { cookie: bob.cookie },
      });
      expect(res.statusCode).toBe(200);
      const rows = res.json() as {
        id: string;
        displayName: string | null;
        avatarUrl: string | null;
      }[];
      const alice = rows.find((r) => r.displayName === "alice");
      const bobRow = rows.find((r) => r.displayName === "bob");
      expect(alice?.avatarUrl).toBe(PIC);
      expect(bobRow?.avatarUrl).toBe(null);
      // Privacy: still no sub, no emails.
      expect(rows.every((r) => !("sub" in r) && !("email" in r))).toBe(true);
    } finally {
      await app.close();
    }
  });

  it("roster and participant directory carry avatarUrl", async () => {
    const app = await boot();
    try {
      const alice = await loginAs(app, "alice", { picture: PIC });
      const bob = await loginAs(app, "bob");
      const ev = (
        await app.inject({
          method: "POST",
          url: "/api/v1/events",
          headers: { cookie: alice.cookie },
          payload: { name: "Noel", budgetAmount: 25 },
        })
      ).json();
      await app.inject({
        method: "POST",
        url: `/api/v1/events/${ev.id}/participants`,
        headers: { cookie: alice.cookie },
        payload: { userId: bob.id },
      });

      const detail = (
        await app.inject({
          method: "GET",
          url: `/api/v1/events/${ev.id}`,
          headers: { cookie: alice.cookie },
        })
      ).json();
      const aliceRoster = detail.roster.find((r: any) => r.displayName === "alice");
      const bobRoster = detail.roster.find((r: any) => r.displayName === "bob");
      expect(aliceRoster.avatarUrl).toBe(PIC);
      expect(bobRoster.avatarUrl).toBe(null);

      // The directory is organiser-only while draft; bob reads it once drawn.
      const pub = await app.inject({
        method: "POST",
        url: `/api/v1/events/${ev.id}/publish`,
        headers: { cookie: alice.cookie },
      });
      expect(pub.statusCode).toBe(200);
      const dir = (
        await app.inject({
          method: "GET",
          url: `/api/v1/events/${ev.id}/participants`,
          headers: { cookie: bob.cookie },
        })
      ).json();
      const aliceDir = dir.find((r: any) => r.displayName === "alice");
      expect(aliceDir.avatarUrl).toBe(PIC);
      expect(dir.find((r: any) => r.displayName === "bob").avatarUrl).toBe(null);
    } finally {
      await app.close();
    }
  });

  it("my-giftee exposes the giftee's avatarUrl after publish", async () => {
    const app = await boot();
    try {
      const alice = await loginAs(app, "alice", { picture: PIC });
      const bob = await loginAs(app, "bob");
      const ev = (
        await app.inject({
          method: "POST",
          url: "/api/v1/events",
          headers: { cookie: alice.cookie },
          payload: { name: "Noel", budgetAmount: 25 },
        })
      ).json();
      await app.inject({
        method: "POST",
        url: `/api/v1/events/${ev.id}/participants`,
        headers: { cookie: alice.cookie },
        payload: { userId: bob.id },
      });
      const pub = await app.inject({
        method: "POST",
        url: `/api/v1/events/${ev.id}/publish`,
        headers: { cookie: alice.cookie },
      });
      expect(pub.statusCode).toBe(200);

      const mine = await app.inject({
        method: "GET",
        url: `/api/v1/events/${ev.id}/my-giftee`,
        headers: { cookie: alice.cookie },
      });
      expect(mine.statusCode).toBe(200);
      const giftee = mine.json().giftee as { avatarUrl: string | null };
      // 2-person draw: alice's giftee is bob (no picture) or alice? Solver
      // excludes self-gifts, so with two participants each gifts the other.
      expect(giftee.avatarUrl).toBe(null);

      const bobs = await app.inject({
        method: "GET",
        url: `/api/v1/events/${ev.id}/my-giftee`,
        headers: { cookie: bob.cookie },
      });
      expect(bobs.json().giftee.avatarUrl).toBe(PIC);
    } finally {
      await app.close();
    }
  });
});

describe("migration v6", () => {
  it("adds avatar_url to an existing (v5) database and fresh boots carry it", () => {
    for (const mode of ["legacy", "fresh"] as const) {
      const { sqlite } = openDb(":memory:");
      if (mode === "legacy") {
        // Replay only migrations 1..5, then bring v6 in on top.
        sqlite.exec(
          `CREATE TABLE __migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);`,
        );
        for (const m of MIGRATIONS.filter((m) => m.version <= 5)) sqlite.exec(m.sql);
        for (const m of MIGRATIONS.filter((m) => m.version <= 5))
          sqlite.prepare(`INSERT INTO __migrations VALUES (?, ?)`).run(m.version, 0);
        runMigrations(sqlite);
      } else {
        runMigrations(sqlite);
      }
      const cols = sqlite.prepare(`PRAGMA table_info(users)`).all() as { name: string }[];
      expect(cols.map((c) => c.name)).toContain("avatar_url");
      sqlite
        .prepare(`INSERT INTO users (id, sub, created_at, updated_at) VALUES (?, ?, ?, ?)`)
        .run("u1", "sub-x", 0, 0);
      expect(
        (sqlite.prepare(`SELECT avatar_url FROM users WHERE id = 'u1'`).get() as any).avatar_url,
      ).toBe(null);
      sqlite.close();
    }
  });
});
